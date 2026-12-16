-- Security hardening migration:
-- 1. Disable & revoke legacy phone-to-email login lookup RPC (`resolve_login_email_by_phone`).
-- 2. Revoke unnecessary `anon` / `PUBLIC` grants on tables and RPCs.
-- 3. Harden `is_bhw()`, `get_user_facility()`, `get_cho_inventory_medicines()`,
--    `dispense_walk_in()`, `add_patient_manual_dispensing_record()`, and
--    `update_bhw_inventory_threshold()` against inactive facilities / spoofed facility IDs.
-- 4. Tighten RLS policies on `deleted_items_log`, `stock_deficit_audits`, `patients`,
--    `medicine_request_items`, `stock_returns`, and `medicine_dispensing` (Option B:
--    block direct client INSERTs and guard direct UPDATEs to follow-up fields only).

-- ============================================================================
-- 1. Disable & revoke retired phone-to-email lookup RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.resolve_login_email_by_phone(p_phone_number text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    RAISE EXCEPTION 'Phone login lookup has been disabled.'
        USING errcode = '42501';
END;
$function$;

REVOKE ALL ON FUNCTION public.resolve_login_email_by_phone(text) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 2. Revoke unnecessary table & function privileges from `anon` / `PUBLIC`
-- ============================================================================
REVOKE ALL ON TABLE public.deleted_items_log FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.deleted_items_log FROM authenticated;
GRANT SELECT ON TABLE public.deleted_items_log TO authenticated;

REVOKE ALL ON TABLE public.stock_deficit_audits FROM anon;
REVOKE INSERT, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.stock_deficit_audits FROM authenticated;
GRANT SELECT, UPDATE ON TABLE public.stock_deficit_audits TO authenticated;

REVOKE ALL ON FUNCTION public.add_patient_manual_dispensing_record_idempotent(
    uuid, uuid, uuid, integer, integer, uuid, text, text, date, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_patient_manual_dispensing_record_idempotent(
    uuid, uuid, uuid, integer, integer, uuid, text, text, date, text
) TO authenticated;

REVOKE ALL ON FUNCTION public.dispense_walk_in(uuid, jsonb, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispense_walk_in(uuid, jsonb, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.dispose_inventory_batches(uuid[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispose_inventory_batches(uuid[], text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.reconcile_stock_deficit(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_stock_deficit(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.set_own_passcode_status(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_own_passcode_status(boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.update_inventory_batch_delta(
    uuid, uuid, integer, integer, text, date, date, text, numeric, text, text, text, text, integer
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_inventory_batch_delta(
    uuid, uuid, integer, integer, text, date, date, text, numeric, text, text, text, text, integer
) TO authenticated;

REVOKE ALL ON FUNCTION public.prevent_transaction_deletion() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_other_program_date() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 3. Harden auth/facility helper functions
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_user_facility()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT p.facility_id
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = public.get_current_profile_id()
       AND p.status = 'ACTIVE'
       AND f.status = 'ACTIVE';
$function$;

CREATE OR REPLACE FUNCTION public.is_bhw()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
          FROM public.profiles p
          JOIN public.facilities f ON f.id = p.facility_id
         WHERE p.id = public.get_current_profile_id()
           AND p.role = 'BHW'
           AND p.status = 'ACTIVE'
           AND f.status = 'ACTIVE'
           AND f.facility_type = 'HEALTH_CENTER'
    );
$function$;

-- ============================================================================
-- 4. Harden RPC authorization & facility validation
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_cho_inventory_medicines()
 RETURNS TABLE(
     id uuid,
     generic_name text,
     brand_name text,
     dosage text,
     unit_of_measure text,
     physical_quantity bigint,
     reserved_quantity bigint,
     available_quantity bigint
 )
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
BEGIN
    IF auth.uid() IS NULL OR NOT (public.is_bhw() OR public.is_pharma_i() OR public.is_pharma_ii()) THEN
        RAISE EXCEPTION 'Only active PRDS staff can view CHO inventory availability.'
            USING errcode = '42501';
    END IF;

    RETURN QUERY
    WITH physical_stock AS (
        SELECT
            i.medicine_id,
            SUM(i.quantity)::bigint AS quantity,
            STRING_AGG(DISTINCT NULLIF(pg_catalog.btrim(i.brand_name), ''), ', ') AS brand_name
          FROM public.inventory i
          JOIN public.facilities f ON f.id = i.facility_id
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
           AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.quantity > 0
           AND (i.expiration_date IS NULL OR i.expiration_date > CURRENT_DATE)
         GROUP BY i.medicine_id
        HAVING SUM(i.quantity) > 0
    ),
    request_reserved AS (
        SELECT ri.medicine_id, SUM(ri.quantity)::bigint AS quantity
          FROM public.medicine_request_items ri
          JOIN public.medicine_requests r ON r.id = ri.request_id
         WHERE r.status = 'PENDING'
           AND NOT EXISTS (
               SELECT 1
                 FROM public.medicine_request_fulfillments mf
                WHERE mf.request_item_id = ri.id
           )
         GROUP BY ri.medicine_id
    ),
    program_reserved AS (
        SELECT pm.medicine_id, SUM(pm.quantity_allocated)::bigint AS quantity
          FROM public.program_medicines pm
          JOIN public.other_programs op ON op.id = pm.program_id
          JOIN public.facilities f ON f.id = op.facility_id
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
           AND op.status IN ('UPCOMING', 'ONGOING')
           AND pm.quantity_allocated > 0
         GROUP BY pm.medicine_id
    ),
    reserved_stock AS (
        SELECT
            COALESCE(rr.medicine_id, pr.medicine_id) AS medicine_id,
            (COALESCE(rr.quantity, 0) + COALESCE(pr.quantity, 0))::bigint AS quantity
          FROM request_reserved rr
          FULL OUTER JOIN program_reserved pr ON pr.medicine_id = rr.medicine_id
    )
    SELECT
        m.id,
        m.generic_name,
        ps.brand_name AS brand_name,
        m.dosage,
        m.unit_of_measure,
        ps.quantity AS physical_quantity,
        COALESCE(rs.quantity, 0)::bigint AS reserved_quantity,
        GREATEST(ps.quantity - COALESCE(rs.quantity, 0), 0)::bigint AS available_quantity
      FROM physical_stock ps
      JOIN public.medicines m ON m.id = ps.medicine_id
      LEFT JOIN reserved_stock rs ON rs.medicine_id = ps.medicine_id
     ORDER BY m.generic_name, m.dosage;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_bhw_inventory_threshold(
    p_medicine_id uuid,
    p_threshold integer,
    p_facility_id uuid DEFAULT NULL::uuid
)
 RETURNS TABLE(id uuid, medicine_id uuid, facility_id uuid, threshold integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
  v_caller_profile public.profiles%ROWTYPE;
  v_target_facility_id uuid;
  v_fmt_id uuid;
BEGIN
  SELECT *
    INTO v_caller_profile
    FROM public.profiles p
   WHERE p.id = auth.uid()
     AND p.status = 'ACTIVE';

  IF v_caller_profile.id IS NULL THEN
    RAISE EXCEPTION 'An active user profile is required.'
      USING errcode = '42501';
  END IF;

  IF v_caller_profile.role NOT IN ('BHW', 'PHARMA_I', 'PHARMA_II') THEN
    RAISE EXCEPTION 'Only BHWs or CHO pharmacy staff can update inventory thresholds.'
      USING errcode = '42501';
  END IF;

  IF v_caller_profile.role = 'BHW' THEN
    IF NOT public.is_bhw() THEN
      RAISE EXCEPTION 'Your assigned health center must be active to update thresholds.'
        USING errcode = '42501';
    END IF;

    IF p_facility_id IS NOT NULL AND p_facility_id <> v_caller_profile.facility_id THEN
      RAISE EXCEPTION 'You can only edit inventory thresholds for your own barangay health station.'
        USING errcode = '42501';
    END IF;

    v_target_facility_id := v_caller_profile.facility_id;
  ELSE
    IF NOT (public.is_pharma_i() OR public.is_pharma_ii()) THEN
      RAISE EXCEPTION 'Only active CHO pharmacy staff can update facility thresholds.'
        USING errcode = '42501';
    END IF;

    v_target_facility_id := COALESCE(p_facility_id, v_caller_profile.facility_id);
  END IF;

  IF v_target_facility_id IS NULL OR NOT EXISTS (
    SELECT 1
      FROM public.facilities f
     WHERE f.id = v_target_facility_id
       AND f.status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'Active target facility not found.'
      USING errcode = 'P0001';
  END IF;

  IF p_threshold IS NULL OR p_threshold < 0 THEN
    RAISE EXCEPTION 'Threshold must be zero or higher.'
      USING errcode = '22023';
  END IF;

  INSERT INTO public.facility_medicine_thresholds AS fmt (
    facility_id,
    medicine_id,
    threshold,
    is_custom,
    updated_at
  )
  VALUES (
    v_target_facility_id,
    p_medicine_id,
    p_threshold,
    true,
    pg_catalog.now()
  )
  ON CONFLICT ON CONSTRAINT uq_facility_medicine_threshold DO UPDATE
  SET threshold = EXCLUDED.threshold,
      is_custom = true,
      updated_at = EXCLUDED.updated_at
  RETURNING fmt.id INTO v_fmt_id;

  INSERT INTO public.activity_logs (user_id, action, module, details)
  VALUES (
    auth.uid(),
    'Update Threshold',
    'Inventory',
    'Updated inventory threshold to ' || p_threshold || ' for medicine ' || p_medicine_id || ' at facility ' || v_target_facility_id
  );

  RETURN QUERY
  SELECT
    fmt.id,
    fmt.medicine_id,
    fmt.facility_id,
    fmt.threshold
  FROM public.facility_medicine_thresholds fmt
  WHERE fmt.id = v_fmt_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dispense_walk_in(
    p_patient_id uuid,
    p_items jsonb,
    p_prescribed_by text,
    p_transaction_id uuid DEFAULT NULL::uuid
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
    v_patient public.patients%ROWTYPE;
    v_transaction_id uuid;
    v_item record;
    v_batch record;
    v_take integer;
    v_available integer;
    v_program_reserved integer;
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

        IF v_program_reserved > 0 AND v_item.quantity > GREATEST(0, v_available - v_program_reserved) THEN
            RAISE EXCEPTION 'Requested quantity (%) exceeds unreserved stock (% units reserved for scheduled health programs).',
                v_item.quantity, v_program_reserved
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
                pg_catalog.now(),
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
    END LOOP;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        CASE WHEN v_deficit_count > 0 THEN 'Medicine Released (Deficit Logged)' ELSE 'Medicine Released' END,
        'Dispensing',
        'Released walk-in dispensing transaction '
            || pg_catalog.upper(pg_catalog.substr(v_transaction_id::text, 1, 8))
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

CREATE OR REPLACE FUNCTION public.add_patient_manual_dispensing_record(
    p_patient_id uuid,
    p_medicine_id uuid,
    p_needed_quantity integer,
    p_quantity integer,
    p_dispensing_facility_id uuid,
    p_prescribed_by text,
    p_manual_dispensed_by text,
    p_dispense_date date,
    p_record_type text DEFAULT 'HISTORY_ONLY'::text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_available_quantity integer;
    v_batch record;
    v_caller_facility uuid;
    v_caller_id uuid;
    v_caller_role public.user_role;
    v_dispensing_id uuid;
    v_first_dispensing_id uuid;
    v_patient_facility uuid;
    v_remaining integer;
    v_take integer;
    v_transaction_id uuid := gen_random_uuid();
BEGIN
    SELECT p.id, p.role, p.facility_id
      INTO v_caller_id, v_caller_role, v_caller_facility
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE'
       AND f.status = 'ACTIVE'
       AND f.facility_type = 'CHO';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'An active CHO account is required to add manual patient records.'
            USING errcode = '42501';
    END IF;

    IF v_caller_role NOT IN ('PHARMA_I', 'PHARMA_II') THEN
        RAISE EXCEPTION 'Only CHO staff can add manual patient records.'
            USING errcode = '42501';
    END IF;

    SELECT pt.facility_id
      INTO v_patient_facility
      FROM public.patients pt
     WHERE pt.id = p_patient_id;

    p_record_type := COALESCE(p_record_type, 'HISTORY_ONLY');

    IF p_record_type NOT IN ('HISTORY_ONLY', 'BARANGAY_DISPENSING_LOG') THEN
        RAISE EXCEPTION 'Choose a valid record type.'
            USING errcode = '22023';
    END IF;

    IF p_patient_id IS NULL
       OR p_medicine_id IS NULL
       OR p_dispensing_facility_id IS NULL
       OR p_needed_quantity IS NULL
       OR p_quantity IS NULL
       OR p_needed_quantity <= 0
       OR p_quantity <= 0
       OR p_needed_quantity < p_quantity
       OR NULLIF(pg_catalog.btrim(COALESCE(p_prescribed_by, '')), '') IS NULL
       OR NULLIF(pg_catalog.btrim(COALESCE(p_manual_dispensed_by, '')), '') IS NULL
       OR p_dispense_date IS NULL
       OR p_dispense_date > CURRENT_DATE THEN
        RAISE EXCEPTION 'Complete all manual record fields with valid values.'
            USING errcode = '22023';
    END IF;

    IF v_patient_facility IS NULL THEN
        RAISE EXCEPTION 'Patient not found.'
            USING errcode = 'P0001';
    END IF;

    IF p_dispensing_facility_id NOT IN (v_caller_facility, v_patient_facility) THEN
        RAISE EXCEPTION 'Dispensing facility must be CHO/current facility or the patient registered health center.'
            USING errcode = '42501';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.medicines m WHERE m.id = p_medicine_id) THEN
        RAISE EXCEPTION 'Medicine not found.'
            USING errcode = 'P0001';
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM public.facilities f
         WHERE f.id = p_dispensing_facility_id
           AND f.status = 'ACTIVE'
    ) THEN
        RAISE EXCEPTION 'Active dispensing facility not found.'
            USING errcode = 'P0001';
    END IF;

    IF p_record_type = 'HISTORY_ONLY' THEN
        INSERT INTO public.medicine_dispensing (
            facility_id,
            medicine_id,
            inventory_id,
            quantity,
            needed_quantity,
            prescribed_by,
            dispensing_type,
            dispensed_by,
            patient_id,
            dispense_date,
            dispensing_transaction_id,
            is_manual_record,
            manual_dispensed_by,
            record_type
        )
        VALUES (
            p_dispensing_facility_id,
            p_medicine_id,
            NULL,
            p_quantity,
            p_needed_quantity,
            pg_catalog.btrim(p_prescribed_by),
            'WALK_IN',
            v_caller_id,
            p_patient_id,
            p_dispense_date::timestamptz,
            v_transaction_id,
            true,
            pg_catalog.btrim(p_manual_dispensed_by),
            'HISTORY_ONLY'
        )
        RETURNING id INTO v_first_dispensing_id;
    ELSE
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(p_dispensing_facility_id::text || ':' || p_medicine_id::text, 0)
        );

        PERFORM i.id
          FROM public.inventory i
         WHERE i.facility_id = p_dispensing_facility_id
           AND i.medicine_id = p_medicine_id
           AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.quantity > 0
           AND i.expiration_date > CURRENT_DATE
         ORDER BY i.expiration_date, i.date_received, i.id
         FOR UPDATE;

        SELECT COALESCE(SUM(i.quantity), 0)::integer
          INTO v_available_quantity
          FROM public.inventory i
         WHERE i.facility_id = p_dispensing_facility_id
           AND i.medicine_id = p_medicine_id
           AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.quantity > 0
           AND i.expiration_date > CURRENT_DATE;

        IF v_available_quantity < p_quantity THEN
            RAISE EXCEPTION 'Not enough available stock at the selected dispensing facility. Available quantity: %.', v_available_quantity
                USING errcode = 'P0001';
        END IF;

        v_remaining := p_quantity;

        FOR v_batch IN
            SELECT i.id, i.quantity, i.unit_cost
              FROM public.inventory i
             WHERE i.facility_id = p_dispensing_facility_id
               AND i.medicine_id = p_medicine_id
               AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
               AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
               AND i.quantity > 0
               AND i.expiration_date > CURRENT_DATE
             ORDER BY i.expiration_date, i.date_received, i.id
        LOOP
            EXIT WHEN v_remaining <= 0;
            v_take := LEAST(v_batch.quantity, v_remaining);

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
                dispensing_type,
                dispensed_by,
                patient_id,
                dispense_date,
                dispensing_transaction_id,
                is_manual_record,
                manual_dispensed_by,
                record_type,
                unit_cost_at_dispense
            )
            VALUES (
                p_dispensing_facility_id,
                p_medicine_id,
                v_batch.id,
                v_take,
                p_needed_quantity,
                pg_catalog.btrim(p_prescribed_by),
                'WALK_IN',
                v_caller_id,
                p_patient_id,
                p_dispense_date::timestamptz,
                v_transaction_id,
                true,
                pg_catalog.btrim(p_manual_dispensed_by),
                'BARANGAY_DISPENSING_LOG',
                v_batch.unit_cost
            )
            RETURNING id INTO v_dispensing_id;

            IF v_first_dispensing_id IS NULL THEN
                v_first_dispensing_id := v_dispensing_id;
            END IF;

            v_remaining := v_remaining - v_take;
        END LOOP;
    END IF;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        CASE WHEN p_record_type = 'BARANGAY_DISPENSING_LOG'
            THEN 'Barangay Dispensing Log Added'
            ELSE 'Manual Patient Record Added'
        END,
        'Patients',
        'Added '
            || pg_catalog.lower(pg_catalog.replace(p_record_type, '_', ' '))
            || ' transaction '
            || pg_catalog.upper(pg_catalog.substr(v_transaction_id::text, 1, 8))
            || ' for patient ' || p_patient_id || '.'
    );

    RETURN jsonb_build_object(
        'id', v_first_dispensing_id,
        'transaction_id', v_transaction_id,
        'record_type', p_record_type
    );
END;
$function$;

-- ============================================================================
-- 5. Tighten RLS policies across tables (using ALTER POLICY)
-- ============================================================================

-- 5a. deleted_items_log: restrict SELECT to active staff only
ALTER POLICY "Allow authenticated read deleted_items_log"
    ON public.deleted_items_log
    USING (public.is_bhw() OR public.is_pharma_i() OR public.is_pharma_ii());

-- 5b. stock_deficit_audits: require ACTIVE profile + active facility helpers
ALTER POLICY "Staff read stock deficit audits"
    ON public.stock_deficit_audits
    USING (
        public.is_pharma_i()
        OR public.is_pharma_ii()
        OR (public.is_bhw() AND facility_id = public.get_user_facility())
    );

ALTER POLICY "Pharma review stock deficit audits"
    ON public.stock_deficit_audits
    USING (public.is_pharma_i() OR public.is_pharma_ii())
    WITH CHECK (public.is_pharma_i() OR public.is_pharma_ii());

-- 5c. patients: explicitly require is_bhw() on BHW insert/update policies
ALTER POLICY "bhw_insert_patients"
    ON public.patients
    WITH CHECK (public.is_bhw() AND facility_id = public.get_user_facility());

ALTER POLICY "bhw_update_patients"
    ON public.patients
    USING (public.is_bhw() AND facility_id = public.get_user_facility())
    WITH CHECK (public.is_bhw() AND facility_id = public.get_user_facility());

-- 5d. medicine_request_items: restrict BHW item insertion to own PENDING facility requests
ALTER POLICY "create_request_items"
    ON public.medicine_request_items
    WITH CHECK (
        EXISTS (
            SELECT 1
              FROM public.medicine_requests mr
             WHERE mr.id = medicine_request_items.request_id
               AND mr.status = 'PENDING'::public.request_status
               AND (
                   public.is_pharma_i()
                   OR public.is_pharma_ii()
                   OR (
                       public.is_bhw()
                       AND mr.requested_by = (SELECT auth.uid())
                       AND mr.facility_id = public.get_user_facility()
                   )
               )
        )
    );

-- 5e. stock_returns: BHW can only insert PENDING returns for own facility & own identity
ALTER POLICY "stock_returns_insert_for_roles"
    ON public.stock_returns
    WITH CHECK (
        public.is_pharma_i()
        OR public.is_pharma_ii()
        OR (
            public.is_bhw()
            AND public.is_same_facility(facility_id)
            AND status = 'PENDING'
            AND (submitted_by_id IS NULL OR submitted_by_id = (SELECT auth.uid()))
            AND confirmed_by_id IS NULL
            AND confirmed_at IS NULL
        )
    );

-- 5f. medicine_dispensing (Option B):
--     Block direct client INSERTs (dispensing must use atomic RPCs) and guard
--     direct UPDATEs so only non-voided follow-up fields can be modified.
ALTER POLICY "bhw_insert_dispensing"
    ON public.medicine_dispensing
    WITH CHECK (false);

ALTER POLICY "bhw_update_dispensing"
    ON public.medicine_dispensing
    USING (public.is_bhw() AND facility_id = public.get_user_facility() AND voided_at IS NULL)
    WITH CHECK (public.is_bhw() AND facility_id = public.get_user_facility() AND voided_at IS NULL);

ALTER POLICY "pharma_staff_update_dispensing"
    ON public.medicine_dispensing
    USING ((public.is_pharma_i() OR public.is_pharma_ii()) AND voided_at IS NULL)
    WITH CHECK ((public.is_pharma_i() OR public.is_pharma_ii()) AND voided_at IS NULL);

CREATE OR REPLACE FUNCTION public.enforce_medicine_dispensing_update_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
    -- SECURITY DEFINER RPCs (e.g. void_dispensing_transaction) run as the function
    -- owner (`postgres`), whereas direct PostgREST client calls run as `authenticated`/`anon`.
    IF current_user IN ('authenticated', 'anon') THEN
        IF NOT (public.is_bhw() OR public.is_pharma_i() OR public.is_pharma_ii()) THEN
            RAISE EXCEPTION 'Only active staff can update dispensing follow-up details.'
                USING errcode = '42501';
        END IF;

        IF OLD.voided_at IS NOT NULL THEN
            RAISE EXCEPTION 'Voided dispensing records cannot be modified.'
                USING errcode = 'P0001';
        END IF;

        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
           OR NEW.medicine_id IS DISTINCT FROM OLD.medicine_id
           OR NEW.inventory_id IS DISTINCT FROM OLD.inventory_id
           OR NEW.quantity IS DISTINCT FROM OLD.quantity
           OR NEW.dispensing_type IS DISTINCT FROM OLD.dispensing_type
           OR NEW.dispensed_by IS DISTINCT FROM OLD.dispensed_by
           OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
           OR NEW.dispense_date IS DISTINCT FROM OLD.dispense_date
           OR NEW.dispensing_transaction_id IS DISTINCT FROM OLD.dispensing_transaction_id
           OR NEW.voided_by IS DISTINCT FROM OLD.voided_by
           OR NEW.voided_at IS DISTINCT FROM OLD.voided_at
           OR NEW.void_reason IS DISTINCT FROM OLD.void_reason
           OR NEW.prescribed_by IS DISTINCT FROM OLD.prescribed_by
           OR NEW.needed_quantity IS DISTINCT FROM OLD.needed_quantity
           OR NEW.is_manual_record IS DISTINCT FROM OLD.is_manual_record
           OR NEW.manual_dispensed_by IS DISTINCT FROM OLD.manual_dispensed_by
           OR NEW.record_type IS DISTINCT FROM OLD.record_type
           OR NEW.unit_cost_at_dispense IS DISTINCT FROM OLD.unit_cost_at_dispense
           OR NEW.total_cost_at_dispense IS DISTINCT FROM OLD.total_cost_at_dispense THEN
            RAISE EXCEPTION 'Only follow-up details may be edited on an existing dispensing record.'
                USING errcode = '42501';
        END IF;

        IF NEW.follow_up_action IS NOT NULL THEN
            IF NEW.follow_up_action NOT IN ('SCHEDULE_NEXT_WEEK', 'REFER_TO_BARANGAY') THEN
                RAISE EXCEPTION 'Invalid follow-up action.'
                    USING errcode = '22023';
            END IF;

            IF NEW.follow_up_action = 'SCHEDULE_NEXT_WEEK' AND NEW.follow_up_date IS NULL THEN
                RAISE EXCEPTION 'Follow-up date is required when scheduling a return visit.'
                    USING errcode = '22023';
            END IF;

            IF NEW.follow_up_action = 'REFER_TO_BARANGAY' AND (
                NEW.referred_facility_id IS NULL
                OR NOT EXISTS (
                    SELECT 1
                      FROM public.facilities f
                     WHERE f.id = NEW.referred_facility_id
                       AND f.status = 'ACTIVE'
                )
            ) THEN
                RAISE EXCEPTION 'A valid active barangay health center is required for referral.'
                    USING errcode = '22023';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$function$;

CREATE OR REPLACE TRIGGER trg_enforce_medicine_dispensing_update_guard
    BEFORE UPDATE ON public.medicine_dispensing
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_medicine_dispensing_update_guard();

REVOKE ALL ON FUNCTION public.enforce_medicine_dispensing_update_guard() FROM PUBLIC, anon, authenticated;
