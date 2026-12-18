-- Support optional backdated dispense_date for Backlog Dispensing entries
-- while keeping normal daily walk-in dispensing 100% backwards-compatible.
-- Drops the previous 4-arg overloads before creating the 5-arg functions
-- so PostgREST RPC resolution remains unambiguous.

DROP FUNCTION IF EXISTS public.dispense_walk_in_idempotent(uuid, uuid, jsonb, text);
DROP FUNCTION IF EXISTS public.dispense_walk_in(uuid, jsonb, text, uuid);

CREATE OR REPLACE FUNCTION public.dispense_walk_in(
    p_patient_id uuid,
    p_items jsonb,
    p_prescribed_by text,
    p_transaction_id uuid DEFAULT NULL::uuid,
    p_dispense_date timestamptz DEFAULT NULL::timestamptz
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_caller_id uuid;
    v_caller_facility uuid;
    v_caller_facility_type public.facility_type;
    v_caller_role public.user_role;
    v_patient public.patients%ROWTYPE;
    v_transaction_id uuid;
    v_item record;
    v_batch record;
    v_take integer;
    v_available integer;
    v_program_reserved integer;
    v_request_reserved integer;
    v_total_reserved integer;
    v_remaining integer;
    v_dispensing_id uuid;
    v_last_batch_id uuid;
    v_last_batch_num text;
    v_last_unit_cost numeric(10,2);
    v_fallback_batch_id uuid;
    v_fallback_batch_num text;
    v_fallback_unit_cost numeric(10,2);
    v_deficit_count integer := 0;
    v_effective_dispense_date timestamptz := COALESCE(p_dispense_date, pg_catalog.now());
    v_month_start timestamptz := (pg_catalog.date_trunc('month', COALESCE(p_dispense_date, pg_catalog.now()) AT TIME ZONE 'Asia/Manila')) AT TIME ZONE 'Asia/Manila';
    v_month_end timestamptz := (pg_catalog.date_trunc('month', COALESCE(p_dispense_date, pg_catalog.now()) AT TIME ZONE 'Asia/Manila') + interval '1 month') AT TIME ZONE 'Asia/Manila';
    v_is_backdated boolean := p_dispense_date IS NOT NULL
        AND (p_dispense_date AT TIME ZONE 'Asia/Manila')::date < (pg_catalog.now() AT TIME ZONE 'Asia/Manila')::date;
    v_prior_released integer;
    v_prior_needed integer;
    v_prior_follow_up_action text;
    v_prior_referred_facility_id uuid;
    v_referred_facility_name text;
    v_medicine_label text;
    v_patient_name text;
    v_total_after integer;
    v_needed_total integer;
    v_remaining_after integer;
BEGIN
    IF p_dispense_date IS NOT NULL
       AND (p_dispense_date AT TIME ZONE 'Asia/Manila')::date > (pg_catalog.now() AT TIME ZONE 'Asia/Manila')::date THEN
        RAISE EXCEPTION 'Dispense date cannot be in the future.'
            USING errcode = '22023';
    END IF;

    SELECT p.id, p.facility_id, f.facility_type, p.role
      INTO v_caller_id, v_caller_facility, v_caller_facility_type, v_caller_role
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE'
       AND f.status = 'ACTIVE';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'An active account assigned to an active facility is required to dispense medicine.'
            USING errcode = '42501';
    END IF;

    IF v_caller_role NOT IN ('BHW', 'PHARMA_I', 'PHARMA_II') THEN
        RAISE EXCEPTION 'Your role cannot perform walk-in dispensing.'
            USING errcode = '42501';
    END IF;

    IF NULLIF(pg_catalog.btrim(COALESCE(p_prescribed_by, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Prescribed by is required.'
            USING errcode = '22023';
    END IF;

    IF p_items IS NULL
       OR jsonb_typeof(p_items) <> 'array'
       OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Add at least one medicine before completing the dispensing.'
            USING errcode = '22023';
    END IF;

    IF v_caller_role = 'BHW' AND EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_items) AS x(follow_up_action text)
         WHERE x.follow_up_action = 'REFER_TO_BARANGAY'
    ) THEN
        RAISE EXCEPTION 'Barangay health workers cannot refer claims to another facility.'
            USING errcode = '42501';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_items) AS x(
              medicine_id uuid,
              needed_quantity integer,
              quantity integer,
              follow_up_action text,
              follow_up_date date,
              referred_facility_id uuid
          )
         WHERE x.medicine_id IS NULL
            OR x.quantity IS NULL
            OR x.needed_quantity IS NULL
            OR x.quantity <= 0
            OR x.needed_quantity <= 0
            OR x.needed_quantity < x.quantity
            OR (
                x.follow_up_action IS NOT NULL
                AND (
                    x.follow_up_action NOT IN ('SCHEDULE_NEXT_WEEK', 'REFER_TO_BARANGAY')
                    OR (x.follow_up_action = 'SCHEDULE_NEXT_WEEK' AND x.follow_up_date IS NULL)
                    OR (
                        x.follow_up_action = 'REFER_TO_BARANGAY'
                        AND (
                            x.referred_facility_id IS NULL
                            OR NOT EXISTS (
                                SELECT 1
                                  FROM public.facilities rf
                                 WHERE rf.id = x.referred_facility_id
                                   AND rf.status = 'ACTIVE'
                            )
                        )
                    )
                )
            )
    ) THEN
        RAISE EXCEPTION 'Every cart line requires valid needed, released, and follow-up details.'
            USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM (
              SELECT x.medicine_id
                FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid)
               GROUP BY x.medicine_id
              HAVING count(*) > 1
          ) duplicated
    ) THEN
        RAISE EXCEPTION 'Each medicine may only appear once in the cart.'
            USING errcode = '22023';
    END IF;

    SELECT *
      INTO v_patient
      FROM public.patients pt
     WHERE pt.id = p_patient_id
       AND pt.archived_at IS NULL
     FOR UPDATE;

    IF v_patient.id IS NULL THEN
        RAISE EXCEPTION 'Active patient not found.'
            USING errcode = 'P0001';
    END IF;

    IF v_caller_role = 'BHW' AND v_patient.facility_id <> v_caller_facility THEN
        RAISE EXCEPTION 'Barangay health workers can only dispense to patients of their own facility.'
            USING errcode = '42501';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid, quantity integer)
          JOIN LATERAL (
              SELECT
                  max(COALESCE(md.needed_quantity, md.quantity))::integer AS needed_quantity,
                  COALESCE(sum(md.quantity), 0)::integer AS released_quantity
                FROM public.medicine_dispensing md
               WHERE COALESCE(md.record_type, 'LIVE_DISPENSING') <> 'HISTORY_ONLY'
                 AND COALESCE(md.is_manual_record, false) = false
                 AND md.patient_id = p_patient_id
                 AND md.medicine_id = x.medicine_id
                 AND md.voided_at IS NULL
                 AND md.dispense_date >= v_month_start
                 AND md.dispense_date < v_month_end
          ) prior ON true
         WHERE prior.needed_quantity IS NOT NULL
           AND (
               prior.released_quantity >= prior.needed_quantity
               OR prior.released_quantity + x.quantity > prior.needed_quantity
           )
    ) THEN
        RAISE EXCEPTION 'This patient has already reached or exceeded the prescribed quantity for this medicine this month.'
            USING errcode = 'P0001';
    END IF;

    FOR v_item IN
        SELECT DISTINCT x.medicine_id
          FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid)
         ORDER BY x.medicine_id
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_caller_facility::text || ':' || v_item.medicine_id::text, 0)
        );
    END LOOP;

    PERFORM i.id
      FROM public.inventory i
     WHERE i.facility_id = v_caller_facility
       AND i.medicine_id IN (
           SELECT x.medicine_id
             FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid)
       )
     ORDER BY i.expiration_date, i.date_received, i.id
     FOR UPDATE;

    v_transaction_id := COALESCE(p_transaction_id, gen_random_uuid());
    v_patient_name := NULLIF(
        pg_catalog.btrim(COALESCE(v_patient.first_name, '') || ' ' || COALESCE(v_patient.last_name, '')),
        ''
    );

    FOR v_item IN
        SELECT
            x.medicine_id,
            max(x.needed_quantity)::integer AS needed_quantity,
            sum(x.quantity)::integer AS quantity,
            max(x.follow_up_action) FILTER (WHERE x.needed_quantity > x.quantity) AS follow_up_action,
            max(x.follow_up_date) FILTER (WHERE x.needed_quantity > x.quantity) AS follow_up_date,
            (max(x.referred_facility_id::text) FILTER (WHERE x.needed_quantity > x.quantity))::uuid AS referred_facility_id
          FROM jsonb_to_recordset(p_items) AS x(
              medicine_id uuid,
              needed_quantity integer,
              quantity integer,
              follow_up_action text,
              follow_up_date date,
              referred_facility_id uuid
          )
         GROUP BY x.medicine_id
         ORDER BY x.medicine_id
    LOOP
        v_prior_released := 0;
        v_prior_needed := 0;
        v_prior_follow_up_action := NULL;
        v_prior_referred_facility_id := NULL;

        IF v_caller_facility_type = 'CHO' THEN
            SELECT
                COALESCE(SUM(md.quantity), 0)::integer,
                COALESCE(MAX(COALESCE(md.needed_quantity, md.quantity)), 0)::integer
              INTO v_prior_released, v_prior_needed
              FROM public.medicine_dispensing md
             WHERE COALESCE(md.record_type, 'LIVE_DISPENSING') <> 'HISTORY_ONLY'
               AND COALESCE(md.is_manual_record, false) = false
               AND md.patient_id = p_patient_id
               AND md.medicine_id = v_item.medicine_id
               AND md.voided_at IS NULL
               AND md.dispense_date >= v_month_start
               AND md.dispense_date < v_month_end;

            SELECT md.follow_up_action, md.referred_facility_id
              INTO v_prior_follow_up_action, v_prior_referred_facility_id
              FROM public.medicine_dispensing md
             WHERE COALESCE(md.record_type, 'LIVE_DISPENSING') <> 'HISTORY_ONLY'
               AND COALESCE(md.is_manual_record, false) = false
               AND md.patient_id = p_patient_id
               AND md.medicine_id = v_item.medicine_id
               AND md.voided_at IS NULL
               AND md.dispense_date >= v_month_start
               AND md.dispense_date < v_month_end
               AND md.follow_up_action IS NOT NULL
             ORDER BY md.dispense_date DESC, md.id DESC
             LIMIT 1;
        END IF;

        SELECT COALESCE(SUM(i.quantity), 0)::integer
          INTO v_available
          FROM public.inventory i
         WHERE i.facility_id = v_caller_facility
           AND i.medicine_id = v_item.medicine_id
           AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.quantity > 0
           AND i.expiration_date > CURRENT_DATE;

        SELECT COALESCE(SUM(pm.quantity_allocated), 0)::integer
          INTO v_program_reserved
          FROM public.program_medicines pm
          JOIN public.other_programs op ON op.id = pm.program_id
         WHERE op.facility_id = v_caller_facility
           AND op.status IN ('UPCOMING', 'ONGOING')
           AND pm.medicine_id = v_item.medicine_id
           AND pm.quantity_allocated > 0;

        v_request_reserved := 0;
        IF v_caller_facility_type = 'CHO' THEN
            SELECT COALESCE(SUM(ri.quantity), 0)::integer
              INTO v_request_reserved
              FROM public.medicine_request_items ri
              JOIN public.medicine_requests r ON r.id = ri.request_id
             WHERE ri.medicine_id = v_item.medicine_id
               AND r.status = 'PENDING'
               AND NOT EXISTS (
                   SELECT 1
                     FROM public.medicine_request_fulfillments mf
                    WHERE mf.request_item_id = ri.id
               );
        END IF;

        v_total_reserved := v_program_reserved + v_request_reserved;

        IF v_total_reserved > 0 AND v_item.quantity > GREATEST(0, v_available - v_total_reserved) THEN
            RAISE EXCEPTION 'Requested quantity (%) exceeds unreserved stock (% units reserved for scheduled programs and pending barangay requests).',
                v_item.quantity, v_total_reserved
                USING errcode = '22003';
        END IF;

        v_remaining := v_item.quantity;
        v_last_batch_id := NULL;
        v_last_batch_num := NULL;
        v_last_unit_cost := NULL;

        FOR v_batch IN
            SELECT i.id, i.quantity, i.batch_number, i.unit_cost
              FROM public.inventory i
             WHERE i.facility_id = v_caller_facility
               AND i.medicine_id = v_item.medicine_id
               AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
               AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
               AND i.quantity > 0
               AND i.expiration_date > CURRENT_DATE
             ORDER BY i.expiration_date ASC, i.date_received ASC, i.id ASC
        LOOP
            EXIT WHEN v_remaining <= 0;

            v_take := LEAST(v_batch.quantity, v_remaining);
            v_last_batch_id := v_batch.id;
            v_last_batch_num := v_batch.batch_number;
            v_last_unit_cost := v_batch.unit_cost;

            UPDATE public.inventory
               SET quantity = quantity - v_take,
                   updated_at = pg_catalog.now()
             WHERE public.inventory.id = v_batch.id;

            INSERT INTO public.medicine_dispensing (
                facility_id,
                medicine_id,
                inventory_id,
                quantity,
                needed_quantity,
                prescribed_by,
                follow_up_action,
                follow_up_date,
                referred_facility_id,
                dispensing_type,
                dispensed_by,
                patient_id,
                dispense_date,
                dispensing_transaction_id,
                record_type,
                unit_cost_at_dispense
            )
            VALUES (
                v_caller_facility,
                v_item.medicine_id,
                v_batch.id,
                v_take,
                v_item.needed_quantity,
                pg_catalog.btrim(p_prescribed_by),
                v_item.follow_up_action,
                v_item.follow_up_date,
                v_item.referred_facility_id,
                'WALK_IN',
                v_caller_id,
                p_patient_id,
                v_effective_dispense_date,
                v_transaction_id,
                'LIVE_DISPENSING',
                v_batch.unit_cost
            )
            RETURNING public.medicine_dispensing.id INTO v_dispensing_id;

            v_remaining := v_remaining - v_take;
        END LOOP;

        IF v_remaining > 0 THEN
            v_deficit_count := v_deficit_count + 1;

            IF v_last_batch_id IS NOT NULL THEN
                v_fallback_batch_id := v_last_batch_id;
                v_fallback_batch_num := v_last_batch_num;
                v_fallback_unit_cost := v_last_unit_cost;
            ELSE
                SELECT i.id, i.batch_number, i.unit_cost
                  INTO v_fallback_batch_id, v_fallback_batch_num, v_fallback_unit_cost
                  FROM public.inventory i
                 WHERE i.facility_id = v_caller_facility
                   AND i.medicine_id = v_item.medicine_id
                   AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
                   AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
                 ORDER BY
                     CASE WHEN i.expiration_date > CURRENT_DATE THEN 0 ELSE 1 END,
                     i.expiration_date ASC,
                     i.date_received DESC,
                     i.id ASC
                 LIMIT 1;
            END IF;

            INSERT INTO public.medicine_dispensing (
                facility_id,
                medicine_id,
                inventory_id,
                quantity,
                needed_quantity,
                prescribed_by,
                follow_up_action,
                follow_up_date,
                referred_facility_id,
                dispensing_type,
                dispensed_by,
                patient_id,
                dispense_date,
                dispensing_transaction_id,
                record_type,
                unit_cost_at_dispense
            )
            VALUES (
                v_caller_facility,
                v_item.medicine_id,
                v_fallback_batch_id,
                v_remaining,
                v_item.needed_quantity,
                pg_catalog.btrim(p_prescribed_by),
                v_item.follow_up_action,
                v_item.follow_up_date,
                v_item.referred_facility_id,
                'WALK_IN',
                v_caller_id,
                p_patient_id,
                v_effective_dispense_date,
                v_transaction_id,
                'LIVE_DISPENSING',
                COALESCE(v_fallback_unit_cost, 0)
            )
            RETURNING public.medicine_dispensing.id INTO v_dispensing_id;

            INSERT INTO public.stock_deficit_audits (
                dispensing_id,
                dispensing_transaction_id,
                facility_id,
                medicine_id,
                inventory_batch_id,
                batch_number,
                dispensed_by,
                dispensed_quantity,
                available_at_sync,
                deficit_quantity,
                status
            )
            VALUES (
                v_dispensing_id,
                v_transaction_id,
                v_caller_facility,
                v_item.medicine_id,
                v_fallback_batch_id,
                v_fallback_batch_num,
                v_caller_id,
                v_item.quantity,
                v_available,
                v_remaining,
                'PENDING_RECONCILIATION'
            );

            INSERT INTO public.notifications (
                user_id,
                title,
                message,
                created_at
            )
            SELECT
                p.id,
                'Stock Deficit Warning (Offline Sync)',
                pg_catalog.format(
                    'Walk-in dispensing recorded a deficit of %s units for medicine %s at facility %s.',
                    v_remaining,
                    v_item.medicine_id,
                    v_caller_facility
                ),
                pg_catalog.now()
              FROM public.profiles p
             WHERE p.role = 'PHARMA_II'
               AND p.status = 'ACTIVE';
        END IF;

        IF v_caller_facility_type = 'CHO'
           AND v_prior_follow_up_action = 'REFER_TO_BARANGAY'
           AND v_prior_referred_facility_id IS NOT NULL
           AND v_prior_referred_facility_id <> v_caller_facility THEN
            SELECT
                pg_catalog.btrim(
                    COALESCE(m.generic_name, 'Medicine') ||
                    CASE
                        WHEN NULLIF(pg_catalog.btrim(COALESCE(m.dosage, '')), '') IS NOT NULL
                            THEN ' ' || pg_catalog.btrim(m.dosage)
                        ELSE ''
                    END
                )
              INTO v_medicine_label
              FROM public.medicines m
             WHERE m.id = v_item.medicine_id;

            SELECT f.facility_name
              INTO v_referred_facility_name
              FROM public.facilities f
             WHERE f.id = v_prior_referred_facility_id;

            v_total_after := COALESCE(v_prior_released, 0) + v_item.quantity;
            v_needed_total := GREATEST(COALESCE(v_prior_needed, 0), v_item.needed_quantity);
            v_remaining_after := GREATEST(0, v_needed_total - v_total_after);

            INSERT INTO public.notifications (
                user_id,
                title,
                message,
                created_at
            )
            SELECT
                p.id,
                'Referred Medicine Claimed at CHO',
                CASE
                    WHEN v_remaining_after = 0 THEN
                        pg_catalog.format(
                            '%s (%s units) for %s — previously referred to %s — has been released at City Health Office. Claim status: Completed (%s/%s claimed).',
                            COALESCE(v_medicine_label, 'Medicine'),
                            v_item.quantity,
                            COALESCE(v_patient_name, 'patient'),
                            COALESCE(v_referred_facility_name, 'Barangay Health Center'),
                            v_total_after,
                            v_needed_total
                        )
                    ELSE
                        pg_catalog.format(
                            '%s (%s units) for %s — previously referred to %s — was released at City Health Office (%s/%s claimed, %s remaining).',
                            COALESCE(v_medicine_label, 'Medicine'),
                            v_item.quantity,
                            COALESCE(v_patient_name, 'patient'),
                            COALESCE(v_referred_facility_name, 'Barangay Health Center'),
                            v_total_after,
                            v_needed_total,
                            v_remaining_after
                        )
                END,
                pg_catalog.now()
              FROM public.profiles p
             WHERE p.facility_id = v_prior_referred_facility_id
               AND p.status = 'ACTIVE';
        END IF;
    END LOOP;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        CASE
            WHEN v_is_backdated AND v_deficit_count > 0 THEN 'Medicine Released (Backlog, Deficit Logged)'
            WHEN v_is_backdated THEN 'Medicine Released (Backlog)'
            WHEN v_deficit_count > 0 THEN 'Medicine Released (Deficit Logged)'
            ELSE 'Medicine Released'
        END,
        'Dispensing',
        'Released walk-in dispensing transaction '
            || pg_catalog.upper(pg_catalog.substr(v_transaction_id::text, 1, 8))
            || ' for patient ' || p_patient_id
            || CASE
                   WHEN v_is_backdated THEN ' (Backdated to ' || pg_catalog.to_char(v_effective_dispense_date AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD') || ')'
                   ELSE ''
               END
            || CASE WHEN v_deficit_count > 0 THEN ' with stock deficit logged for review.' ELSE '.' END
    );

    RETURN jsonb_build_object(
        'transaction_id', v_transaction_id,
        'facility_id', v_caller_facility,
        'patient_id', p_patient_id,
        'dispensed_at', v_effective_dispense_date,
        'deficits_logged', v_deficit_count
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.dispense_walk_in(
    p_patient_id uuid,
    p_items jsonb,
    p_prescribed_by text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    RETURN public.dispense_walk_in(p_patient_id, p_items, p_prescribed_by, NULL::uuid, NULL::timestamptz);
END;
$function$;

CREATE OR REPLACE FUNCTION public.dispense_walk_in_idempotent(
    p_operation_id uuid,
    p_patient_id uuid,
    p_items jsonb,
    p_prescribed_by text,
    p_dispense_date timestamptz DEFAULT NULL::timestamptz
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_existing public.dispensing_idempotency_keys%rowtype;
  v_result jsonb;
BEGIN
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION 'Operation ID is required.' USING errcode = '22023';
  END IF;

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.' USING errcode = '42501';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_operation_id::text, 0)
  );

  SELECT *
    INTO v_existing
    FROM public.dispensing_idempotency_keys
   WHERE operation_id = p_operation_id;

  IF FOUND THEN
    IF v_existing.user_id IS DISTINCT FROM auth.uid()
      OR v_existing.patient_id IS DISTINCT FROM p_patient_id
      OR v_existing.items IS DISTINCT FROM p_items
      OR v_existing.prescribed_by IS DISTINCT FROM pg_catalog.btrim(p_prescribed_by)
    THEN
      RAISE EXCEPTION 'Operation ID was already used for a different dispensing request.'
        USING errcode = '22023';
    END IF;

    RETURN v_existing.result;
  END IF;

  v_result := public.dispense_walk_in(p_patient_id, p_items, p_prescribed_by, p_operation_id, p_dispense_date);

  INSERT INTO public.dispensing_idempotency_keys (
    operation_id,
    user_id,
    patient_id,
    items,
    prescribed_by,
    result
  )
  VALUES (
    p_operation_id,
    auth.uid(),
    p_patient_id,
    p_items,
    pg_catalog.btrim(p_prescribed_by),
    v_result
  );

  RETURN v_result;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.dispense_walk_in(uuid, jsonb, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dispense_walk_in(uuid, jsonb, text, uuid, timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dispense_walk_in_idempotent(uuid, uuid, jsonb, text, timestamptz) TO authenticated, service_role;

