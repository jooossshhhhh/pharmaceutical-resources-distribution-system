-- ==============================================================================
-- Migration: 20261115110000_audit_remediation_hardening.sql
-- Purpose:
--   1. Optimize FEFO partial index on public.inventory to include id ASC tiebreaker.
--   2. Harden public.dispense_walk_in with:
--      - Sargable monthly eligibility date-range predicate for index usage
--      - Transaction-scoped advisory locks per (facility_id, medicine_id)
--      - Explicit status = 'ACTIVE' and intake_type <> 'RETURN' lot filtering
--      - Restored Clinical Conflict Resolution (stock_deficit_audits) for offline
--        dispensing and returned-stock reconciliations
--   3. Optimize public.get_patient_monthly_claim_status with sargable date range.
--   4. Expand public.record_activity_log to permit Passcode Configured/Removed.
--   5. Harden public.set_own_passcode_status with SET search_path TO ''.
--   6. Update public.audit_direct_row_change() to log Batch Disposed on inventory.
-- ==============================================================================

-- 1. FEFO Partial Index Optimization (Include id ASC tiebreaker)
CREATE INDEX IF NOT EXISTS idx_inventory_fefo_active_v2
  ON public.inventory (facility_id, medicine_id, expiration_date ASC, date_received ASC, id ASC)
  WHERE quantity > 0;

-- 2. Harden and Restore Conflict-Tolerant Walk-In Dispensing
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
DECLARE
    v_caller_id uuid;
    v_caller_facility uuid;
    v_caller_role public.user_role;
    v_patient public.patients%rowtype;
    v_transaction_id uuid;
    v_item record;
    v_batch record;
    v_take integer;
    v_available integer;
    v_remaining integer;
    v_dispensing_id uuid;
    v_fallback_batch_id uuid;
    v_fallback_batch_num text;
    v_fallback_unit_cost numeric(10,2);
    v_deficit_count integer := 0;
    v_month_start timestamptz := pg_catalog.date_trunc('month', pg_catalog.now());
    v_month_end timestamptz := pg_catalog.date_trunc('month', pg_catalog.now()) + interval '1 month';
BEGIN
    SELECT p.id, p.facility_id, p.role
      INTO v_caller_id, v_caller_facility, v_caller_role
      FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'An active account is required to dispense medicine.'
            USING errcode = '42501';
    END IF;

    IF v_caller_role NOT IN ('BHW', 'PHARMA_I', 'PHARMA_II') THEN
        RAISE EXCEPTION 'Your role cannot perform walk-in dispensing.'
            USING errcode = '42501';
    END IF;

    IF v_caller_facility IS NULL THEN
        RAISE EXCEPTION 'Your account is not assigned to a facility.'
            USING errcode = '42501';
    END IF;

    IF nullif(pg_catalog.btrim(coalesce(p_prescribed_by, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Prescribed by is required.'
            USING errcode = '22023';
    END IF;

    IF p_items IS NULL
       OR jsonb_typeof(p_items) <> 'array'
       OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Add at least one medicine before completing the dispensing.'
            USING errcode = '22023';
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
                    OR (x.follow_up_action = 'REFER_TO_BARANGAY' AND x.referred_facility_id IS NULL)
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

    -- Enforce monthly limit per medicine using sargable date range:
    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid, quantity integer)
          JOIN LATERAL (
              SELECT
                  max(coalesce(md.needed_quantity, md.quantity))::integer AS needed_quantity,
                  coalesce(sum(md.quantity), 0)::integer AS released_quantity
                FROM public.medicine_dispensing md
               WHERE coalesce(md.record_type, 'LIVE_DISPENSING') <> 'HISTORY_ONLY'
                 AND coalesce(md.is_manual_record, false) = false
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

    -- Acquire deterministic advisory locks per (facility_id, medicine_id) in medicine_id order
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

    v_transaction_id := gen_random_uuid();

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
        SELECT coalesce(sum(i.quantity), 0)::integer
          INTO v_available
          FROM public.inventory i
         WHERE i.facility_id = v_caller_facility
           AND i.medicine_id = v_item.medicine_id
           AND coalesce(i.status, 'ACTIVE') = 'ACTIVE'
           AND coalesce(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.quantity > 0
           AND i.expiration_date > current_date;

        v_remaining := v_item.quantity;

        -- 1. Deduct from available active unexpired procurement batches using FEFO
        FOR v_batch IN
            SELECT i.id, i.quantity, i.batch_number, i.unit_cost
              FROM public.inventory i
             WHERE i.facility_id = v_caller_facility
               AND i.medicine_id = v_item.medicine_id
               AND coalesce(i.status, 'ACTIVE') = 'ACTIVE'
               AND coalesce(i.intake_type, 'PROCUREMENT') <> 'RETURN'
               AND i.quantity > 0
               AND i.expiration_date > current_date
             ORDER BY i.expiration_date ASC, i.date_received ASC, i.id ASC
        LOOP
            EXIT WHEN v_remaining <= 0;

            v_take := least(v_batch.quantity, v_remaining);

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
                pg_catalog.now(),
                v_transaction_id,
                'LIVE_DISPENSING',
                v_batch.unit_cost
            )
            RETURNING public.medicine_dispensing.id INTO v_dispensing_id;

            v_remaining := v_remaining - v_take;
        END LOOP;

        -- 2. CLINICAL CONFLICT RESOLUTION:
        -- If physical medicine was dispensed offline or from returned stock not in commercial inventory,
        -- record the clinical dispensing event and log the deficit in stock_deficit_audits for PHARMA_II review.
        IF v_remaining > 0 THEN
            v_deficit_count := v_deficit_count + 1;

            SELECT i.id, i.batch_number, i.unit_cost
              INTO v_fallback_batch_id, v_fallback_batch_num, v_fallback_unit_cost
              FROM public.inventory i
             WHERE i.facility_id = v_caller_facility
               AND i.medicine_id = v_item.medicine_id
             ORDER BY i.expiration_date DESC, i.date_received DESC, i.id DESC
             LIMIT 1;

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
                pg_catalog.now(),
                v_transaction_id,
                'LIVE_DISPENSING',
                coalesce(v_fallback_unit_cost, 0)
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
    END LOOP;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        CASE WHEN v_deficit_count > 0 THEN 'Medicine Released (Deficit Logged)' ELSE 'Medicine Released' END,
        'Dispensing',
        'Released walk-in dispensing transaction '
            || upper(substr(v_transaction_id::text, 1, 8))
            || ' for patient ' || p_patient_id
            || CASE WHEN v_deficit_count > 0 THEN ' with stock deficit logged for review.' ELSE '.' END
    );

    RETURN jsonb_build_object(
        'transaction_id', v_transaction_id,
        'facility_id', v_caller_facility,
        'patient_id', p_patient_id,
        'dispensed_at', pg_catalog.now(),
        'deficits_logged', v_deficit_count
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.dispense_walk_in(uuid, jsonb, text) FROM public;
REVOKE ALL ON FUNCTION public.dispense_walk_in(uuid, jsonb, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.dispense_walk_in(uuid, jsonb, text) TO authenticated;

-- 3. Optimize get_patient_monthly_claim_status with sargable date range
CREATE OR REPLACE FUNCTION public.get_patient_monthly_claim_status(
    p_patient_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_caller_id uuid;
    v_caller_facility uuid;
    v_caller_role public.user_role;
    v_patient_facility uuid;
    v_claimed boolean;
    v_month_start timestamptz := pg_catalog.date_trunc('month', pg_catalog.now());
    v_month_end timestamptz := pg_catalog.date_trunc('month', pg_catalog.now()) + interval '1 month';
BEGIN
    SELECT p.id, p.facility_id, p.role
      INTO v_caller_id, v_caller_facility, v_caller_role
      FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'An active account is required to view patient dispensing status.'
            USING errcode = '42501';
    END IF;

    IF v_caller_role NOT IN ('BHW', 'PHARMA_I', 'PHARMA_II') THEN
        RAISE EXCEPTION 'Your role cannot view patient dispensing status.'
            USING errcode = '42501';
    END IF;

    SELECT pt.facility_id
      INTO v_patient_facility
      FROM public.patients pt
     WHERE pt.id = p_patient_id;

    IF v_patient_facility IS NULL THEN
        RAISE EXCEPTION 'Patient not found.'
            USING errcode = 'P0001';
    END IF;

    IF v_caller_role = 'BHW' AND v_patient_facility IS DISTINCT FROM v_caller_facility THEN
        RAISE EXCEPTION 'Barangay health workers can only view dispensing status for patients of their own facility.'
            USING errcode = '42501';
    END IF;

    WITH claim_groups AS (
        SELECT
            md.medicine_id,
            max(coalesce(md.needed_quantity, md.quantity))::integer AS needed_quantity,
            sum(md.quantity)::integer AS released_quantity
          FROM public.medicine_dispensing md
         WHERE coalesce(md.record_type, 'LIVE_DISPENSING') <> 'HISTORY_ONLY'
           AND coalesce(md.is_manual_record, false) = false
           AND md.patient_id = p_patient_id
           AND md.voided_at IS NULL
           AND md.dispense_date >= v_month_start
           AND md.dispense_date < v_month_end
         GROUP BY md.medicine_id
    )
    SELECT EXISTS (SELECT 1 FROM claim_groups)
       AND NOT EXISTS (
           SELECT 1
             FROM claim_groups cg
            WHERE cg.released_quantity < cg.needed_quantity
       )
      INTO v_claimed;

    RETURN jsonb_build_object('claimed_this_month', coalesce(v_claimed, false));
END;
$function$;

-- 4. Update record_activity_log to allow Passcode Configured / Passcode Removed
CREATE OR REPLACE FUNCTION public.record_activity_log(p_action text, p_module text, p_details text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_log_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'An authenticated user is required to record an activity.' USING errcode = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.profiles
     WHERE id = v_user_id
       AND status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'An active profile is required to record an activity.' USING errcode = '42501';
  END IF;

  IF NOT (
    (p_module = 'Inventory' AND p_action IN ('Stock Added', 'Stock Removed', 'Stock Imported', 'Stock Updated', 'Batch Disposed'))
    OR (p_module = 'Stock Returns' AND p_action IN ('Stock Return Submitted', 'Stock Return Confirmed', 'Stock Return Updated'))
    OR (p_module = 'Authentication' AND p_action IN ('User Signed In', 'User Signed Out', 'Passcode Configured', 'Passcode Removed'))
  ) THEN
    RAISE EXCEPTION 'This activity action must be recorded by its owning database operation.' USING errcode = '42501';
  END IF;

  INSERT INTO public.activity_logs (user_id, action, module, details)
  VALUES (
    v_user_id,
    nullif(pg_catalog.btrim(p_action), ''),
    nullif(pg_catalog.btrim(p_module), ''),
    nullif(pg_catalog.btrim(p_details), '')
  )
  RETURNING id INTO v_log_id;

  RETURN v_log_id;
END;
$function$;

-- 5. Harden set_own_passcode_status with SET search_path TO ''
CREATE OR REPLACE FUNCTION public.set_own_passcode_status(
  p_has_passcode boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated.' USING errcode = '42501';
  END IF;

  UPDATE public.profiles
     SET has_passcode = coalesce(p_has_passcode, false),
         passcode_updated_at = CASE WHEN p_has_passcode THEN pg_catalog.now() ELSE NULL END
   WHERE id = v_user_id
     AND status = 'ACTIVE';

  BEGIN
    PERFORM public.record_activity_log(
      CASE WHEN p_has_passcode THEN 'Passcode Configured' ELSE 'Passcode Removed' END,
      'Authentication',
      CASE WHEN p_has_passcode THEN 'User successfully configured a 6-digit login passcode.' ELSE 'User removed their 6-digit login passcode.' END
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object(
    'success', true,
    'has_passcode', coalesce(p_has_passcode, false),
    'updated_at', pg_catalog.now()
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.set_own_passcode_status(boolean) TO authenticated;

-- 6. Update audit_direct_row_change() to log 'Batch Disposed' on inventory status transition
CREATE OR REPLACE FUNCTION public.audit_direct_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid;
  v_row jsonb;
  v_module text;
  v_action text;
  v_label text;
  v_details text;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    IF tg_op = 'DELETE' THEN
      RETURN old;
    END IF;
    RETURN new;
  END IF;

  v_row := CASE WHEN tg_op = 'DELETE' THEN to_jsonb(old) ELSE to_jsonb(new) END;

  IF tg_table_name = 'inventory' AND tg_op = 'UPDATE' THEN
    IF old.status IS DISTINCT FROM new.status AND new.status = 'DISPOSED' THEN
      v_label := coalesce(v_row ->> 'batch_number', v_row ->> 'id', 'inventory');
      INSERT INTO public.activity_logs (user_id, action, module, details)
      VALUES (
        v_user_id,
        'Batch Disposed',
        'Inventory',
        'Batch Disposed: ' || v_label || ' (Method: ' || coalesce(v_row ->> 'disposal_method', 'Unspecified') || ').'
      );
    END IF;
    RETURN new;
  END IF;

  v_module := CASE tg_table_name
    WHEN 'inventory' THEN 'Inventory'
    WHEN 'medicines' THEN 'Medicine Catalog'
    WHEN 'facilities' THEN 'Facility'
    WHEN 'suppliers' THEN 'Supplier'
    WHEN 'patients' THEN 'Patient'
    WHEN 'profiles' THEN 'User Account'
    WHEN 'other_programs' THEN 'Other Program'
    ELSE initcap(replace(tg_table_name, '_', ' '))
  END;

  v_action := CASE
    WHEN tg_table_name = 'inventory' AND tg_op = 'INSERT' THEN 'Stock Added'
    WHEN tg_table_name = 'inventory' AND tg_op = 'DELETE' THEN 'Stock Removed'
    WHEN tg_op = 'INSERT' THEN v_module || ' Created'
    WHEN tg_op = 'UPDATE' THEN v_module || ' Updated'
    WHEN tg_op = 'DELETE' THEN v_module || ' Deleted'
  END;

  IF tg_table_name = 'other_programs' AND tg_op = 'UPDATE' THEN
    IF (old.status IS DISTINCT FROM new.status AND new.status = 'ONGOING')
       OR (old.started_at IS NULL AND new.started_at IS NOT NULL AND new.status IN ('UPCOMING', 'ONGOING')) THEN
      v_action := 'Other Program Started';
    ELSIF old.status IS DISTINCT FROM new.status AND new.status = 'COMPLETED' THEN
      v_action := 'Other Program Completed';
    ELSIF old.status IS DISTINCT FROM new.status AND new.status = 'CANCELLED' THEN
      v_action := 'Other Program Cancelled';
    END IF;
  END IF;

  v_label := coalesce(
    CASE tg_table_name
      WHEN 'medicines' THEN v_row ->> 'generic_name'
      WHEN 'facilities' THEN v_row ->> 'facility_name'
      WHEN 'suppliers' THEN v_row ->> 'supplier_name'
      WHEN 'patients' THEN concat_ws(' ', v_row ->> 'first_name', v_row ->> 'last_name')
      WHEN 'profiles' THEN concat_ws(' ', v_row ->> 'first_name', v_row ->> 'last_name')
      WHEN 'other_programs' THEN v_row ->> 'program_name'
      WHEN 'inventory' THEN coalesce(v_row ->> 'batch_number', v_row ->> 'id')
      ELSE NULL
    END,
    tg_table_name
  );

  v_details := CASE WHEN tg_table_name = 'inventory'
    THEN v_action || ': ' || v_label || ' (' || coalesce(v_row ->> 'quantity', '0') || ' units).'
    ELSE v_action || ': ' || v_label || '.'
  END;

  INSERT INTO public.activity_logs (user_id, action, module, details)
  VALUES (v_user_id, v_action, v_module, v_details);

  IF tg_op = 'DELETE' THEN
    RETURN old;
  END IF;
  RETURN new;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.audit_direct_row_change() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
