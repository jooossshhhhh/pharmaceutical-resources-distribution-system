-- Support backdated Other Programs (past Scheduled Date + optional Completion Date
-- in Stage 3 Complete & Reconcile Stock) while staying 100% backwards-compatible.
-- Drops the previous 2-arg complete_other_program overload before creating the
-- 3-arg defaulted overload so PostgREST RPC resolution remains unambiguous.

CREATE OR REPLACE FUNCTION public.validate_other_program_date()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_today date := (pg_catalog.now() AT TIME ZONE 'Asia/Manila')::date;
begin
  -- When CHO records a program with a past Scheduled Date (backlog entry),
  -- automatically promote it to ONGOING with started_at anchored to that date
  -- so it is immediately ready for Stage 3 stock reconciliation & completion.
  if new.status = 'UPCOMING' and new.started_at is null and new.program_date < v_today then
    new.status := 'ONGOING';
    new.started_at := (new.program_date::text || 'T08:00:00+08:00')::timestamptz;
  end if;

  if (new.status = 'ONGOING' or (new.status = 'UPCOMING' and new.started_at is not null))
     and (tg_op = 'INSERT' or (old.status is distinct from 'ONGOING' and old.started_at is null)) then
    if new.program_date > v_today then
      raise exception 'Scheduled date has not arrived yet. Reschedule the program to today before marking it as in progress.' using errcode = '22023';
    end if;
  end if;

  return new;
end;
$function$;

DROP FUNCTION IF EXISTS public.complete_other_program(uuid, jsonb);

CREATE OR REPLACE FUNCTION public.complete_other_program(
    p_program_id uuid,
    p_returns jsonb DEFAULT '[]'::jsonb,
    p_completed_at timestamptz DEFAULT NULL::timestamptz
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
    v_program public.other_programs%ROWTYPE;
    v_item record;
    v_inventory record;
    v_allocated integer;
    v_returned integer;
    v_dispensed integer;
    v_remaining integer;
    v_take integer;
    v_stock integer;
    v_reserved integer;
    v_total_allocated integer := 0;
    v_total_returned integer := 0;
    v_total_dispensed integer := 0;
    v_effective_completed_at timestamptz := COALESCE(p_completed_at, pg_catalog.now());
    v_completed_date_pht date := (COALESCE(p_completed_at, pg_catalog.now()) AT TIME ZONE 'Asia/Manila')::date;
    v_today_pht date := (pg_catalog.now() AT TIME ZONE 'Asia/Manila')::date;
    v_is_backdated boolean := p_completed_at IS NOT NULL
        AND (p_completed_at AT TIME ZONE 'Asia/Manila')::date < (pg_catalog.now() AT TIME ZONE 'Asia/Manila')::date;
BEGIN
    IF auth.uid() IS NULL OR NOT (public.is_pharma_i() OR public.is_pharma_ii()) THEN
        RAISE EXCEPTION 'Only CHO pharmacists can complete Other Programs.' USING errcode = '42501';
    END IF;

    IF p_completed_at IS NOT NULL AND v_completed_date_pht > v_today_pht THEN
        RAISE EXCEPTION 'Completion date cannot be in the future.' USING errcode = '22023';
    END IF;

    SELECT * INTO v_program FROM public.other_programs WHERE id = p_program_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Program was not found.' USING errcode = 'P0002';
    END IF;

    IF v_program.status = 'COMPLETED' THEN
        RETURN jsonb_build_object('program_id', v_program.id, 'status', 'COMPLETED');
    END IF;

    IF v_program.status NOT IN ('UPCOMING', 'ONGOING') THEN
        RAISE EXCEPTION 'Only upcoming or ongoing programs can be completed.' USING errcode = '22023';
    END IF;

    IF v_program.facility_id IS NULL THEN
        RAISE EXCEPTION 'This program has no dispensing facility.' USING errcode = '22023';
    END IF;

    IF p_completed_at IS NOT NULL AND v_program.program_date IS NOT NULL AND v_completed_date_pht < v_program.program_date THEN
        RAISE EXCEPTION 'Completion date cannot be earlier than the scheduled program date (%).',
            pg_catalog.to_char(v_program.program_date, 'YYYY-MM-DD')
            USING errcode = '22023';
    END IF;

    FOR v_item IN
        SELECT id, medicine_id, quantity_allocated, quantity_used
          FROM public.program_medicines
         WHERE program_id = v_program.id
           AND quantity_allocated > 0
         ORDER BY medicine_id
         FOR UPDATE
    LOOP
        v_allocated := v_item.quantity_allocated;

        SELECT COALESCE((ret.value->>'quantity_returned')::integer, 0)
          INTO v_returned
          FROM jsonb_array_elements(COALESCE(p_returns, '[]'::jsonb)) AS ret(value)
         WHERE NULLIF(ret.value->>'medicine_id', '')::uuid = v_item.medicine_id
         LIMIT 1;

        v_returned := COALESCE(v_returned, 0);

        IF v_returned < 0 OR v_returned > v_allocated THEN
            RAISE EXCEPTION 'Returned quantity must be between 0 and the allocated quantity (%).', v_allocated
                USING errcode = '22023';
        END IF;

        v_dispensed := v_allocated - v_returned;
        v_total_allocated := v_total_allocated + v_allocated;
        v_total_returned := v_total_returned + v_returned;
        v_total_dispensed := v_total_dispensed + v_dispensed;

        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_program.facility_id::text || ':' || v_item.medicine_id::text, 0)
        );

        IF v_dispensed > 0 THEN
            SELECT COALESCE(SUM(quantity), 0)::integer
              INTO v_stock
              FROM public.inventory
             WHERE facility_id = v_program.facility_id
               AND medicine_id = v_item.medicine_id
               AND COALESCE(status, 'ACTIVE') = 'ACTIVE'
               AND COALESCE(intake_type, 'PROCUREMENT') <> 'RETURN'
               AND quantity > 0
               AND (expiration_date IS NULL OR expiration_date > CURRENT_DATE);

            SELECT COALESCE(SUM(pm.quantity_allocated), 0)::integer
              INTO v_reserved
              FROM public.program_medicines pm
              JOIN public.other_programs op ON op.id = pm.program_id
             WHERE op.facility_id = v_program.facility_id
               AND op.status IN ('UPCOMING', 'ONGOING')
               AND op.id <> v_program.id
               AND pm.medicine_id = v_item.medicine_id
               AND pm.quantity_allocated > 0;

            IF v_stock - v_reserved < v_dispensed THEN
                RAISE EXCEPTION 'CHO stock is no longer sufficient to complete this program.' USING errcode = '22003';
            END IF;

            v_remaining := v_dispensed;
            FOR v_inventory IN
                SELECT id, quantity
                  FROM public.inventory
                 WHERE facility_id = v_program.facility_id
                   AND medicine_id = v_item.medicine_id
                   AND COALESCE(status, 'ACTIVE') = 'ACTIVE'
                   AND COALESCE(intake_type, 'PROCUREMENT') <> 'RETURN'
                   AND quantity > 0
                   AND (expiration_date IS NULL OR expiration_date > CURRENT_DATE)
                 ORDER BY expiration_date ASC NULLS LAST, date_received ASC NULLS LAST, id
                 FOR UPDATE
            LOOP
                EXIT WHEN v_remaining = 0;
                v_take := LEAST(v_remaining, v_inventory.quantity);
                UPDATE public.inventory
                   SET quantity = quantity - v_take,
                       updated_at = pg_catalog.now()
                 WHERE id = v_inventory.id;
                v_remaining := v_remaining - v_take;
            END LOOP;
        END IF;

        UPDATE public.program_medicines
           SET quantity_allocated = v_allocated,
               quantity_returned = v_returned,
               quantity_used = v_dispensed
         WHERE id = v_item.id;
    END LOOP;

    UPDATE public.other_programs
       SET status = 'COMPLETED',
           started_at = CASE
               WHEN v_is_backdated THEN
                   LEAST(COALESCE(started_at, v_effective_completed_at), v_effective_completed_at)
               ELSE
                   COALESCE(started_at, pg_catalog.now())
           END,
           completed_at = v_effective_completed_at,
           updated_at = pg_catalog.now()
     WHERE id = v_program.id;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        auth.uid(),
        CASE WHEN v_is_backdated THEN 'Other Program Completed (Backlog)' ELSE 'Other Program Completed' END,
        'Other Programs',
        'Completed other program "' || COALESCE(v_program.program_name, v_program.id::text) || '"'
            || CASE
                   WHEN v_is_backdated THEN ' (Backdated to ' || pg_catalog.to_char(v_completed_date_pht, 'YYYY-MM-DD') || ')'
                   ELSE ''
               END
            || '. Dispensed: ' || v_total_dispensed || ', Returned: ' || v_total_returned || '.'
    );

    RETURN jsonb_build_object(
        'program_id', v_program.id,
        'status', 'COMPLETED',
        'completed_at', v_effective_completed_at,
        'total_allocated', v_total_allocated,
        'total_returned', v_total_returned,
        'total_dispensed', v_total_dispensed
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_other_program(p_program_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return public.complete_other_program(p_program_id, '[]'::jsonb, NULL::timestamptz);
end;
$function$;

GRANT EXECUTE ON FUNCTION public.complete_other_program(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.complete_other_program(uuid, jsonb, timestamptz) TO authenticated, service_role;

