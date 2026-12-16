-- ==============================================================================
-- Migration: 20261115113000_idempotent_tx_and_fefo_deficit_hardening.sql
-- Purpose:
--   1. Allow dispense_walk_in to accept a deterministic p_transaction_id UUID
--      from dispense_walk_in_idempotent (p_operation_id) so offline optimistic
--      records and queued void_dispensing_transaction calls share the exact same
--      transaction UUID as the server.
--   2. Attribute deficit fallback rows in dispense_walk_in to the FEFO batch
--      actually depleted (or nearest-expiry active procurement batch) rather
--      than furthest-expiry batch.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.dispense_walk_in(
    p_patient_id uuid,
    p_items jsonb,
    p_prescribed_by text,
    p_transaction_id uuid DEFAULT NULL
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
    v_last_batch_id uuid;
    v_last_batch_num text;
    v_last_unit_cost numeric(10,2);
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

    v_transaction_id := coalesce(p_transaction_id, gen_random_uuid());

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
        v_last_batch_id := NULL;
        v_last_batch_num := NULL;
        v_last_unit_cost := NULL;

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
                pg_catalog.now(),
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
                   AND coalesce(i.status, 'ACTIVE') = 'ACTIVE'
                   AND coalesce(i.intake_type, 'PROCUREMENT') <> 'RETURN'
                 ORDER BY
                   CASE WHEN i.expiration_date > current_date THEN 0 ELSE 1 END,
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

GRANT EXECUTE ON FUNCTION public.dispense_walk_in(uuid, jsonb, text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.dispense_walk_in_idempotent(
  p_operation_id uuid,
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

  v_result := public.dispense_walk_in(p_patient_id, p_items, p_prescribed_by, p_operation_id);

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

GRANT EXECUTE ON FUNCTION public.dispense_walk_in_idempotent(uuid, uuid, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

