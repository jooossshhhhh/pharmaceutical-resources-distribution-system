-- ==============================================================================
-- Migration: 20261115123000_inventory_ledger_integrity_hardening.sql
-- Applied live via:
--   - inventory_ledger_integrity_hardening_part1
--   - inventory_ledger_integrity_hardening_functions
--   - other_programs_constraints_widening
-- Purpose: Remediate all ledger divergence, phantom stock, over-reservation,
--   double-deduction, and missing constraint/table paths across dispensing,
--   Other Programs, stock returns, medicine requests, manual dispensing,
--   inventory updates, and batch disposal.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Ensure stock_deficit_audits table, constraints, and reconcile RPC exist
-- ------------------------------------------------------------------------------
ALTER TABLE public.medicine_dispensing ALTER COLUMN inventory_id DROP NOT NULL;

CREATE TABLE IF NOT EXISTS public.stock_deficit_audits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispensing_id uuid NOT NULL REFERENCES public.medicine_dispensing(id) ON DELETE CASCADE,
    dispensing_transaction_id uuid NOT NULL,
    facility_id uuid NOT NULL REFERENCES public.facilities(id),
    medicine_id uuid NOT NULL REFERENCES public.medicines(id),
    inventory_batch_id uuid REFERENCES public.inventory(id),
    batch_number text,
    dispensed_by uuid NOT NULL REFERENCES public.profiles(id),
    dispensed_quantity integer NOT NULL,
    available_at_sync integer NOT NULL,
    deficit_quantity integer NOT NULL,
    status text NOT NULL DEFAULT 'PENDING_RECONCILIATION'
        CHECK (status IN ('PENDING_RECONCILIATION', 'RECONCILED', 'VOIDED')),
    reconciliation_action text,
    reconciled_by uuid REFERENCES public.profiles(id),
    reconciled_at timestamptz,
    notes text,
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_facility
    ON public.stock_deficit_audits (facility_id, status);

CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_status
    ON public.stock_deficit_audits (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_tx
    ON public.stock_deficit_audits (dispensing_transaction_id, dispensing_id);

ALTER TABLE public.stock_deficit_audits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff read stock deficit audits" ON public.stock_deficit_audits;
CREATE POLICY "Staff read stock deficit audits"
ON public.stock_deficit_audits
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid()
          AND (
            p.role IN ('PHARMA_I', 'PHARMA_II')
            OR p.facility_id = stock_deficit_audits.facility_id
          )
    )
);

DROP POLICY IF EXISTS "Pharma review stock deficit audits" ON public.stock_deficit_audits;
CREATE POLICY "Pharma review stock deficit audits"
ON public.stock_deficit_audits
FOR UPDATE TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid() AND p.role IN ('PHARMA_I', 'PHARMA_II')
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid() AND p.role IN ('PHARMA_I', 'PHARMA_II')
    )
);

CREATE OR REPLACE FUNCTION public.reconcile_stock_deficit(
    p_audit_id uuid,
    p_action text,
    p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_caller_id uuid;
    v_caller_role public.user_role;
    v_audit public.stock_deficit_audits%ROWTYPE;
BEGIN
    SELECT p.id, p.role
      INTO v_caller_id, v_caller_role
      FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE';

    IF v_caller_id IS NULL OR v_caller_role NOT IN ('PHARMA_I', 'PHARMA_II') THEN
        RAISE EXCEPTION 'Only pharmacists can reconcile stock deficits.'
            USING errcode = '42501';
    END IF;

    IF p_action NOT IN ('ADJUSTED_LEDGER', 'REALLOCATED_FROM_CHO', 'ACKNOWLEDGED_LOSS') THEN
        RAISE EXCEPTION 'Invalid reconciliation action: %.', p_action
            USING errcode = '22023';
    END IF;

    SELECT *
      INTO v_audit
      FROM public.stock_deficit_audits
     WHERE id = p_audit_id
     FOR UPDATE;

    IF v_audit.id IS NULL THEN
        RAISE EXCEPTION 'Stock deficit audit record not found.'
            USING errcode = 'P0001';
    END IF;

    IF v_audit.status <> 'PENDING_RECONCILIATION' THEN
        RAISE EXCEPTION 'This deficit audit has already been reconciled or voided.'
            USING errcode = '22023';
    END IF;

    UPDATE public.stock_deficit_audits
       SET status = 'RECONCILED',
           reconciliation_action = p_action,
           reconciled_by = v_caller_id,
           reconciled_at = pg_catalog.now(),
           notes = COALESCE(p_notes, notes),
           updated_at = pg_catalog.now()
     WHERE id = p_audit_id;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        'Stock Deficit Reconciled',
        'Inventory',
        pg_catalog.format(
            'Reconciled deficit of %s units for medicine %s with action %s.',
            v_audit.deficit_quantity,
            v_audit.medicine_id,
            p_action
        )
    );

    RETURN jsonb_build_object(
        'audit_id', p_audit_id,
        'status', 'RECONCILED',
        'reconciliation_action', p_action
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.reconcile_stock_deficit(uuid, text, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 2. Finding 5C: Preserve disposed_quantity on inventory + atomic disposal RPC
-- ------------------------------------------------------------------------------
ALTER TABLE public.inventory
    ADD COLUMN IF NOT EXISTS disposed_quantity integer NOT NULL DEFAULT 0 CHECK (disposed_quantity >= 0);

CREATE OR REPLACE FUNCTION public.dispose_inventory_batches(
    p_inventory_ids uuid[],
    p_method text,
    p_remarks text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_caller_id uuid;
    v_caller_role public.user_role;
    v_caller_facility uuid;
    v_method text := NULLIF(pg_catalog.btrim(COALESCE(p_method, '')), '');
    v_remarks text := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');
    v_batch record;
    v_disposed_ids uuid[] := ARRAY[]::uuid[];
    v_total_units integer := 0;
BEGIN
    SELECT p.id, p.role, p.facility_id
      INTO v_caller_id, v_caller_role, v_caller_facility
      FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE';

    IF v_caller_id IS NULL OR v_caller_role NOT IN ('BHW', 'PHARMA_I', 'PHARMA_II') THEN
        RAISE EXCEPTION 'An active staff account is required to dispose inventory batches.'
            USING errcode = '42501';
    END IF;

    IF p_inventory_ids IS NULL OR pg_catalog.array_length(p_inventory_ids, 1) IS NULL THEN
        RAISE EXCEPTION 'Select at least one batch to dispose.'
            USING errcode = '22023';
    END IF;

    IF v_method IS NULL THEN
        v_method := 'Condemned & Disposed';
    END IF;

    IF v_caller_role = 'BHW' AND EXISTS (
        SELECT 1
          FROM public.inventory i
         WHERE i.id = ANY(p_inventory_ids)
           AND i.facility_id IS DISTINCT FROM v_caller_facility
    ) THEN
        RAISE EXCEPTION 'Barangay health workers can only dispose inventory belonging to their assigned facility.'
            USING errcode = '42501';
    END IF;

    FOR v_batch IN
        SELECT i.id, i.facility_id, i.medicine_id, i.quantity, i.batch_number, i.status
          FROM public.inventory i
         WHERE i.id = ANY(p_inventory_ids)
         ORDER BY i.id
         FOR UPDATE
    LOOP
        IF COALESCE(v_batch.status, 'ACTIVE') = 'DISPOSED' THEN
            CONTINUE;
        END IF;

        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_batch.facility_id::text || ':' || v_batch.medicine_id::text, 0)
        );

        UPDATE public.inventory
           SET disposed_quantity = COALESCE(disposed_quantity, 0) + COALESCE(v_batch.quantity, 0),
               quantity = 0,
               status = 'DISPOSED',
               disposed_at = pg_catalog.now(),
               disposal_method = v_method,
               disposed_by = v_caller_id,
               updated_at = pg_catalog.now()
         WHERE id = v_batch.id;

        v_disposed_ids := pg_catalog.array_append(v_disposed_ids, v_batch.id);
        v_total_units := v_total_units + COALESCE(v_batch.quantity, 0);

        INSERT INTO public.activity_logs (user_id, action, module, details)
        VALUES (
            v_caller_id,
            'Stock Disposed',
            'Inventory',
            'Disposed ' || COALESCE(v_batch.quantity, 0) || ' units (Lot #'
                || COALESCE(v_batch.batch_number, 'N/A') || '). Method: ' || v_method
                || CASE WHEN v_remarks IS NOT NULL THEN ' (' || v_remarks || ')' ELSE '' END
        );
    END LOOP;

    RETURN jsonb_build_object(
        'disposed_ids', v_disposed_ids,
        'disposed_count', COALESCE(pg_catalog.array_length(v_disposed_ids, 1), 0),
        'total_units_disposed', v_total_units
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.dispose_inventory_batches(uuid[], text, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. Finding 2B: Fix Other Programs constraints ('ONGOING' status and 0 used)
-- ------------------------------------------------------------------------------
ALTER TABLE public.other_programs DROP CONSTRAINT IF EXISTS other_programs_status_check;
ALTER TABLE public.other_programs
    ADD CONSTRAINT other_programs_status_check
    CHECK (status = ANY (ARRAY['UPCOMING'::text, 'ONGOING'::text, 'COMPLETED'::text, 'CANCELLED'::text]));

ALTER TABLE public.program_medicines DROP CONSTRAINT IF EXISTS program_medicines_quantity_used_check;
ALTER TABLE public.program_medicines
    ADD CONSTRAINT program_medicines_quantity_used_check
    CHECK (quantity_used >= 0);

-- ------------------------------------------------------------------------------
-- 4. Finding 1A: Fix void_dispensing_transaction phantom stock & multi-row GROUP BY
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.void_dispensing_transaction(
    p_transaction_id uuid,
    p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_voider_name text;
    v_first_id uuid;
BEGIN
    IF NOT public.is_pharma_ii() THEN
        RAISE EXCEPTION 'Only Pharmacist II can void dispensing transactions.'
            USING errcode = '42501';
    END IF;

    IF NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), '') IS NULL THEN
        RAISE EXCEPTION 'A void reason is required.'
            USING errcode = '22023';
    END IF;

    SELECT md.id
      INTO v_first_id
      FROM public.medicine_dispensing md
     WHERE md.dispensing_transaction_id = p_transaction_id
     ORDER BY md.id
     FOR UPDATE
     LIMIT 1;

    IF v_first_id IS NULL THEN
        RAISE EXCEPTION 'Dispensing transaction not found.'
            USING errcode = 'P0001';
    END IF;

    PERFORM md.id
      FROM public.medicine_dispensing md
     WHERE md.dispensing_transaction_id = p_transaction_id
     ORDER BY md.id
     FOR UPDATE;

    IF EXISTS (
        SELECT 1
          FROM public.medicine_dispensing md
         WHERE md.dispensing_transaction_id = p_transaction_id
           AND md.voided_at IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'This transaction has already been voided.'
            USING errcode = 'P0001';
    END IF;

    PERFORM sda.id
      FROM public.stock_deficit_audits sda
     WHERE sda.dispensing_transaction_id = p_transaction_id
     ORDER BY sda.id
     FOR UPDATE;

    WITH deficit_by_dispensing AS (
        SELECT
            sda.dispensing_id,
            COALESCE(SUM(sda.deficit_quantity), 0)::integer AS unrecovered_deficit
          FROM public.stock_deficit_audits sda
         WHERE sda.dispensing_transaction_id = p_transaction_id
           AND sda.status = 'PENDING_RECONCILIATION'
         GROUP BY sda.dispensing_id
    ),
    voidable_rows AS (
        SELECT
            md.inventory_id,
            SUM(GREATEST(0, md.quantity - COALESCE(dbd.unrecovered_deficit, 0)))::integer AS restore_qty
          FROM public.medicine_dispensing md
          LEFT JOIN deficit_by_dispensing dbd ON dbd.dispensing_id = md.id
         WHERE md.dispensing_transaction_id = p_transaction_id
           AND md.voided_at IS NULL
           AND md.inventory_id IS NOT NULL
         GROUP BY md.inventory_id
        HAVING SUM(GREATEST(0, md.quantity - COALESCE(dbd.unrecovered_deficit, 0))) > 0
    )
    UPDATE public.inventory i
       SET quantity = i.quantity + vr.restore_qty,
           status = CASE WHEN COALESCE(i.status, 'ACTIVE') = 'DISPOSED' AND vr.restore_qty > 0 THEN 'ACTIVE' ELSE i.status END,
           updated_at = pg_catalog.now()
      FROM voidable_rows vr
     WHERE i.id = vr.inventory_id;

    UPDATE public.stock_deficit_audits
       SET status = 'VOIDED',
           notes = CASE
               WHEN COALESCE(notes, '') = '' THEN 'Voided with dispensing transaction: ' || pg_catalog.btrim(p_reason)
               ELSE notes || E'\nVoided with dispensing transaction: ' || pg_catalog.btrim(p_reason)
           END,
           updated_at = pg_catalog.now()
     WHERE dispensing_transaction_id = p_transaction_id
       AND status = 'PENDING_RECONCILIATION';

    UPDATE public.medicine_dispensing md
       SET voided_by = auth.uid(),
           voided_at = pg_catalog.now(),
           void_reason = pg_catalog.btrim(p_reason)
     WHERE md.dispensing_transaction_id = p_transaction_id;

    SELECT pg_catalog.concat_ws(' ', p.first_name, p.last_name)
      INTO v_voider_name
      FROM public.profiles p
     WHERE p.id = auth.uid();

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        auth.uid(),
        'Dispensing Voided',
        'Dispensing',
        'Voided dispensing transaction '
            || pg_catalog.upper(pg_catalog.substr(p_transaction_id::text, 1, 8))
            || '. Stock restored. Reason: '
            || pg_catalog.btrim(p_reason)
    );

    INSERT INTO public.notifications (user_id, title, message)
    SELECT
        p.id,
        'Dispensing Transaction Voided',
        'Walk-in transaction ' || pg_catalog.upper(pg_catalog.substr(p_transaction_id::text, 1, 8))
            || ' was voided by ' || COALESCE(v_voider_name, 'an administrator')
            || ' and the deducted stock was returned to inventory.'
      FROM public.profiles p
     WHERE p.role IN ('PHARMA_I', 'PHARMA_II')
       AND p.status = 'ACTIVE';
END;
$function$;

-- ------------------------------------------------------------------------------
-- 5. Findings 2A, 2C, 4B: Harden Other Programs, Requests, and Walk-In Reservations
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_other_program(
    p_program_id uuid DEFAULT NULL::uuid,
    p_program_name text DEFAULT NULL::text,
    p_program_date date DEFAULT NULL::date,
    p_description text DEFAULT NULL::text,
    p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
    v_program public.other_programs%ROWTYPE;
    v_facility_id uuid;
    v_item record;
    v_stock integer;
    v_program_reserved integer;
    v_request_reserved integer;
    v_reserved integer;
BEGIN
    IF auth.uid() IS NULL OR NOT (public.is_pharma_i() OR public.is_pharma_ii()) THEN
        RAISE EXCEPTION 'Only CHO pharmacists can manage Other Programs.' USING errcode = '42501';
    END IF;

    IF NULLIF(pg_catalog.btrim(p_program_name), '') IS NULL OR p_program_date IS NULL THEN
        RAISE EXCEPTION 'Program name and date are required.' USING errcode = '22023';
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'At least one program medicine is required.' USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements(p_items) AS item
         WHERE NULLIF(item->>'medicine_id', '') IS NULL
            OR COALESCE((item->>'quantity_allocated')::integer, (item->>'quantity_used')::integer, 0) <= 0
    ) THEN
        RAISE EXCEPTION 'Each program medicine needs a positive allocated quantity.' USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements(p_items) AS item
         GROUP BY (item->>'medicine_id')::uuid
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Each medicine may only appear once in a program allocation list.' USING errcode = '22023';
    END IF;

    SELECT facility_id INTO v_facility_id FROM public.profiles WHERE id = auth.uid();
    IF v_facility_id IS NULL THEN
        RAISE EXCEPTION 'Your account is not assigned to a facility.' USING errcode = '22023';
    END IF;

    IF p_program_id IS NULL THEN
        INSERT INTO public.other_programs (facility_id, program_name, program_date, description, status)
        VALUES (
            v_facility_id,
            pg_catalog.btrim(p_program_name),
            p_program_date,
            NULLIF(pg_catalog.btrim(p_description), ''),
            'UPCOMING'
        )
        RETURNING * INTO v_program;
    ELSE
        SELECT * INTO v_program FROM public.other_programs WHERE id = p_program_id FOR UPDATE;
        IF NOT FOUND THEN
            INSERT INTO public.other_programs (id, facility_id, program_name, program_date, description, status)
            VALUES (
                p_program_id,
                v_facility_id,
                pg_catalog.btrim(p_program_name),
                p_program_date,
                NULLIF(pg_catalog.btrim(p_description), ''),
                'UPCOMING'
            )
            RETURNING * INTO v_program;
        ELSE
            IF v_program.status NOT IN ('UPCOMING', 'ONGOING') THEN
                RAISE EXCEPTION 'Only upcoming or ongoing programs can be edited.' USING errcode = '22023';
            END IF;
            IF v_program.facility_id IS NOT NULL AND v_program.facility_id <> v_facility_id THEN
                RAISE EXCEPTION 'This program belongs to another facility.' USING errcode = '42501';
            END IF;

            UPDATE public.other_programs
               SET facility_id = COALESCE(v_program.facility_id, v_facility_id),
                   program_name = pg_catalog.btrim(p_program_name),
                   program_date = p_program_date,
                   description = NULLIF(pg_catalog.btrim(p_description), ''),
                   updated_at = pg_catalog.now()
             WHERE id = p_program_id
            RETURNING * INTO v_program;
        END IF;
    END IF;

    FOR v_item IN
        SELECT
            (item->>'medicine_id')::uuid AS medicine_id,
            SUM(COALESCE((item->>'quantity_allocated')::integer, (item->>'quantity_used')::integer))::integer AS quantity
          FROM jsonb_array_elements(p_items) AS item
         GROUP BY (item->>'medicine_id')::uuid
         ORDER BY (item->>'medicine_id')::uuid
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_program.facility_id::text || ':' || v_item.medicine_id::text, 0)
        );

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
          INTO v_program_reserved
          FROM public.program_medicines pm
          JOIN public.other_programs op ON op.id = pm.program_id
         WHERE op.facility_id = v_program.facility_id
           AND op.status IN ('UPCOMING', 'ONGOING')
           AND op.id <> v_program.id
           AND pm.medicine_id = v_item.medicine_id
           AND pm.quantity_allocated > 0;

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

        v_reserved := v_program_reserved + v_request_reserved;

        IF v_stock - v_reserved < v_item.quantity THEN
            RAISE EXCEPTION 'Insufficient available CHO stock for the selected medicine.' USING errcode = '22003';
        END IF;
    END LOOP;

    UPDATE public.program_medicines
       SET quantity_allocated = 0,
           quantity_returned = 0
     WHERE program_id = v_program.id
       AND medicine_id NOT IN (
           SELECT (item->>'medicine_id')::uuid
             FROM jsonb_array_elements(p_items) AS item
            WHERE NULLIF(item->>'medicine_id', '') IS NOT NULL
       );

    INSERT INTO public.program_medicines (program_id, medicine_id, quantity_allocated, quantity_returned, quantity_used)
    SELECT
        v_program.id,
        (item->>'medicine_id')::uuid,
        COALESCE((item->>'quantity_allocated')::integer, (item->>'quantity_used')::integer),
        0,
        COALESCE((item->>'quantity_allocated')::integer, (item->>'quantity_used')::integer)
      FROM jsonb_array_elements(p_items) AS item
    ON CONFLICT (program_id, medicine_id) DO UPDATE
    SET quantity_allocated = excluded.quantity_allocated,
        quantity_returned = 0,
        quantity_used = excluded.quantity_used;

    RETURN v_program.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_other_program(
    p_program_id uuid,
    p_returns jsonb DEFAULT '[]'::jsonb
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
BEGIN
    IF auth.uid() IS NULL OR NOT (public.is_pharma_i() OR public.is_pharma_ii()) THEN
        RAISE EXCEPTION 'Only CHO pharmacists can complete Other Programs.' USING errcode = '42501';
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
           started_at = COALESCE(started_at, pg_catalog.now()),
           completed_at = pg_catalog.now(),
           updated_at = pg_catalog.now()
     WHERE id = v_program.id;

    RETURN jsonb_build_object(
        'program_id', v_program.id,
        'status', 'COMPLETED',
        'total_allocated', v_total_allocated,
        'total_returned', v_total_returned,
        'total_dispensed', v_total_dispensed
    );
END;
$function$;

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

CREATE OR REPLACE FUNCTION public.submit_bhw_medicine_request(
    p_items jsonb,
    p_remarks text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_available_quantity bigint;
    v_facility_id uuid;
    v_item record;
    v_physical_quantity bigint;
    v_profile_id uuid;
    v_request_id uuid;
    v_request_reserved bigint;
    v_program_reserved bigint;
    v_reserved_quantity bigint;
BEGIN
    SELECT p.id, p.facility_id
      INTO v_profile_id, v_facility_id
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = auth.uid()
       AND p.role = 'BHW'
       AND p.status = 'ACTIVE'
       AND f.facility_type = 'HEALTH_CENTER'
       AND f.status = 'ACTIVE';

    IF v_profile_id IS NULL OR v_facility_id IS NULL THEN
        RAISE EXCEPTION 'An active BHW account assigned to an active health center is required.'
            USING errcode = '42501';
    END IF;

    IF p_items IS NULL
       OR jsonb_typeof(p_items) <> 'array'
       OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Add at least one medicine to the request.'
            USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_items) AS item(medicine_id uuid, quantity integer)
         WHERE item.medicine_id IS NULL OR item.quantity IS NULL OR item.quantity <= 0
    ) THEN
        RAISE EXCEPTION 'Every request item requires a medicine and a positive whole-number quantity.'
            USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_items) AS item(medicine_id uuid, quantity integer)
         GROUP BY item.medicine_id
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Each medicine can appear only once per request.'
            USING errcode = '23505';
    END IF;

    PERFORM i.id
      FROM public.inventory i
      JOIN public.facilities f ON f.id = i.facility_id
     WHERE f.facility_type = 'CHO'
       AND f.status = 'ACTIVE'
       AND i.medicine_id IN (
           SELECT item.medicine_id
             FROM jsonb_to_recordset(p_items) AS item(medicine_id uuid, quantity integer)
       )
     ORDER BY i.id
     FOR UPDATE OF i;

    FOR v_item IN
        SELECT item.medicine_id, item.quantity
          FROM jsonb_to_recordset(p_items) AS item(medicine_id uuid, quantity integer)
         ORDER BY item.medicine_id
    LOOP
        SELECT COALESCE(SUM(i.quantity), 0)::bigint
          INTO v_physical_quantity
          FROM public.inventory i
          JOIN public.facilities f ON f.id = i.facility_id
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
           AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.expiration_date > CURRENT_DATE
           AND i.medicine_id = v_item.medicine_id;

        SELECT COALESCE(SUM(ri.quantity), 0)::bigint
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

        SELECT COALESCE(SUM(pm.quantity_allocated), 0)::bigint
          INTO v_program_reserved
          FROM public.program_medicines pm
          JOIN public.other_programs op ON op.id = pm.program_id
          JOIN public.facilities f ON f.id = op.facility_id
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
           AND op.status IN ('UPCOMING', 'ONGOING')
           AND pm.medicine_id = v_item.medicine_id
           AND pm.quantity_allocated > 0;

        v_reserved_quantity := v_request_reserved + v_program_reserved;
        v_available_quantity := GREATEST(v_physical_quantity - v_reserved_quantity, 0);

        IF v_physical_quantity <= 0 THEN
            RAISE EXCEPTION 'The selected medicine is not currently stocked at CHO.'
                USING errcode = 'P0001';
        END IF;

        IF v_item.quantity > v_available_quantity THEN
            RAISE EXCEPTION 'Requested quantity exceeds the % units currently available at CHO.',
                v_available_quantity
                USING errcode = 'P0001';
        END IF;
    END LOOP;

    INSERT INTO public.medicine_requests (requested_by, facility_id, remarks)
    VALUES (v_profile_id, v_facility_id, NULLIF(pg_catalog.btrim(p_remarks), ''))
    RETURNING id INTO v_request_id;

    INSERT INTO public.medicine_request_items (request_id, medicine_id, quantity)
    SELECT v_request_id, item.medicine_id, item.quantity
      FROM jsonb_to_recordset(p_items) AS item(medicine_id uuid, quantity integer);

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_profile_id,
        'Medicine Request Submitted',
        'Medicine Request',
        'Submitted medicine request ' || v_request_id
    );

    RETURN v_request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_request_release_batches(p_request_id uuid)
RETURNS TABLE(
    request_item_id uuid,
    medicine_id uuid,
    source_inventory_id uuid,
    supplier_id uuid,
    supplier_name text,
    batch_number text,
    quantity integer,
    threshold integer,
    date_received date,
    expiration_date date,
    recommended_quantity integer
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
#variable_conflict use_column
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM public.profiles p
         WHERE p.id = auth.uid()
           AND p.role IN ('PHARMA_I', 'PHARMA_II')
           AND p.status = 'ACTIVE'
    ) THEN
        RAISE EXCEPTION 'Only active CHO pharmacy staff can view release batches.'
            USING errcode = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
          FROM public.medicine_requests r
         WHERE r.id = p_request_id
    ) THEN
        RAISE EXCEPTION 'Medicine request not found.'
            USING errcode = 'P0001';
    END IF;

    RETURN QUERY
    WITH requested_items AS (
        SELECT
            ri.id AS request_item_id,
            ri.medicine_id,
            ri.quantity AS requested_quantity
          FROM public.medicine_request_items ri
         WHERE ri.request_id = p_request_id
    ),
    program_reserved AS (
        SELECT
            pm.medicine_id,
            SUM(pm.quantity_allocated)::bigint AS reserved_qty
          FROM public.program_medicines pm
          JOIN public.other_programs op ON op.id = pm.program_id
          JOIN public.facilities f ON f.id = op.facility_id
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
           AND op.status IN ('UPCOMING', 'ONGOING')
           AND pm.quantity_allocated > 0
         GROUP BY pm.medicine_id
    ),
    cho_batches AS (
        SELECT
            rb.request_item_id,
            rb.medicine_id,
            rb.requested_quantity,
            i.id AS source_inventory_id,
            NULL::uuid AS supplier_id,
            i.supplier_name AS supplier_name,
            i.batch_number,
            i.quantity,
            COALESCE(fmt.threshold, 0) AS threshold,
            i.date_received,
            i.expiration_date,
            COALESCE(pr.reserved_qty, 0)::bigint AS program_reserved_qty,
            SUM(i.quantity) OVER (PARTITION BY rb.request_item_id)::bigint AS total_physical_qty,
            COALESCE(
                SUM(i.quantity) OVER (
                    PARTITION BY rb.request_item_id
                    ORDER BY i.expiration_date, i.date_received, i.id
                    ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                ),
                0
            ) AS prior_quantity
          FROM requested_items rb
          JOIN public.inventory i ON i.medicine_id = rb.medicine_id
          JOIN public.facilities f ON f.id = i.facility_id
          LEFT JOIN public.facility_medicine_thresholds fmt
            ON fmt.facility_id = i.facility_id AND fmt.medicine_id = i.medicine_id
          LEFT JOIN program_reserved pr ON pr.medicine_id = rb.medicine_id
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
           AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.quantity > 0
           AND i.expiration_date > CURRENT_DATE
    )
    SELECT
        cb.request_item_id,
        cb.medicine_id,
        cb.source_inventory_id,
        cb.supplier_id,
        cb.supplier_name,
        cb.batch_number,
        cb.quantity,
        cb.threshold,
        cb.date_received,
        cb.expiration_date,
        GREATEST(
            LEAST(
                cb.quantity,
                cb.requested_quantity - cb.prior_quantity,
                GREATEST(cb.total_physical_qty - cb.program_reserved_qty, 0) - cb.prior_quantity
            ),
            0
        )::integer AS recommended_quantity
      FROM cho_batches cb
     ORDER BY cb.request_item_id, cb.expiration_date, cb.date_received, cb.source_inventory_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.approve_and_release_medicine_request(
    p_request_id uuid,
    p_allocations jsonb,
    p_remarks text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_allocation record;
    v_caller_id uuid;
    v_destination_inventory_id uuid;
    v_request public.medicine_requests%ROWTYPE;
    v_item record;
    v_remaining_consumed integer;
    v_bhs_batch record;
    v_take_consumed integer;
    v_med_lock record;
BEGIN
    SELECT p.id
      INTO v_caller_id
      FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.role IN ('PHARMA_I', 'PHARMA_II')
       AND p.status = 'ACTIVE';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Only active CHO pharmacy staff can release medicine requests.'
            USING errcode = '42501';
    END IF;

    SELECT *
      INTO v_request
      FROM public.medicine_requests r
     WHERE r.id = p_request_id
     FOR UPDATE;

    IF v_request.id IS NULL THEN
        RAISE EXCEPTION 'Medicine request not found.'
            USING errcode = 'P0001';
    END IF;

    IF v_request.status <> 'PENDING' THEN
        RAISE EXCEPTION 'Only pending requests can be released.'
            USING errcode = 'P0001';
    END IF;

    IF p_allocations IS NULL
       OR jsonb_typeof(p_allocations) <> 'array'
       OR jsonb_array_length(p_allocations) = 0 THEN
        RAISE EXCEPTION 'Allocate at least one requested medicine before release.'
            USING errcode = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_allocations) AS a(
              request_item_id uuid,
              source_inventory_id uuid,
              quantity integer
          )
         WHERE a.request_item_id IS NULL
            OR a.source_inventory_id IS NULL
            OR a.quantity IS NULL
            OR a.quantity <= 0
    ) THEN
        RAISE EXCEPTION 'Every lot allocation requires a request item, CHO lot, and positive quantity.'
            USING errcode = '22023';
    END IF;

    FOR v_med_lock IN
        SELECT DISTINCT i.facility_id, i.medicine_id
          FROM jsonb_to_recordset(p_allocations) AS a(source_inventory_id uuid)
          JOIN public.inventory i ON i.id = a.source_inventory_id
         ORDER BY i.facility_id, i.medicine_id
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_med_lock.facility_id::text || ':' || v_med_lock.medicine_id::text, 0)
        );
    END LOOP;

    PERFORM i.id
      FROM public.inventory i
     WHERE i.id IN (
         SELECT a.source_inventory_id
           FROM jsonb_to_recordset(p_allocations) AS a(
               request_item_id uuid,
               source_inventory_id uuid,
               quantity integer
           )
     )
     ORDER BY i.id
     FOR UPDATE;

    IF EXISTS (
        SELECT 1
          FROM jsonb_to_recordset(p_allocations) AS a(
              request_item_id uuid,
              source_inventory_id uuid,
              quantity integer
          )
          LEFT JOIN public.medicine_request_items ri
            ON ri.id = a.request_item_id
           AND ri.request_id = p_request_id
          LEFT JOIN public.inventory i
            ON i.id = a.source_inventory_id
          LEFT JOIN public.facilities f
            ON f.id = i.facility_id
         WHERE ri.id IS NULL
            OR i.id IS NULL
            OR f.facility_type <> 'CHO'
            OR f.status <> 'ACTIVE'
            OR COALESCE(i.status, 'ACTIVE') <> 'ACTIVE'
            OR COALESCE(i.intake_type, 'PROCUREMENT') = 'RETURN'
            OR i.medicine_id <> ri.medicine_id
            OR i.expiration_date <= CURRENT_DATE
    ) THEN
        RAISE EXCEPTION 'One or more selected lots cannot fulfill this request item.'
            USING errcode = 'P0001';
    END IF;

    IF EXISTS (
        WITH allocation_totals AS (
            SELECT a.request_item_id, SUM(a.quantity)::integer AS quantity
              FROM jsonb_to_recordset(p_allocations) AS a(
                  request_item_id uuid,
                  source_inventory_id uuid,
                  quantity integer
              )
             GROUP BY a.request_item_id
        )
        SELECT 1
          FROM allocation_totals at
          JOIN public.medicine_request_items ri ON ri.id = at.request_item_id
         WHERE ri.request_id = p_request_id
           AND at.quantity > ri.quantity
    ) THEN
        RAISE EXCEPTION 'Release quantity cannot exceed requested quantity.'
            USING errcode = '22023';
    END IF;

    IF EXISTS (
        WITH batch_totals AS (
            SELECT a.source_inventory_id, SUM(a.quantity)::integer AS quantity
              FROM jsonb_to_recordset(p_allocations) AS a(
                  request_item_id uuid,
                  source_inventory_id uuid,
                  quantity integer
              )
             GROUP BY a.source_inventory_id
        )
        SELECT 1
          FROM batch_totals bt
          JOIN public.inventory i ON i.id = bt.source_inventory_id
         WHERE bt.quantity > i.quantity
    ) THEN
        RAISE EXCEPTION 'Lot allocation exceeds current CHO stock. Refresh and try again.'
            USING errcode = 'P0001';
    END IF;

    IF EXISTS (
        WITH medicine_alloc_totals AS (
            SELECT i.facility_id, i.medicine_id, SUM(a.quantity)::integer AS alloc_qty
              FROM jsonb_to_recordset(p_allocations) AS a(
                  request_item_id uuid,
                  source_inventory_id uuid,
                  quantity integer
              )
              JOIN public.inventory i ON i.id = a.source_inventory_id
             GROUP BY i.facility_id, i.medicine_id
        ),
        cho_physical AS (
            SELECT i.facility_id, i.medicine_id, COALESCE(SUM(i.quantity), 0)::integer AS physical_qty
              FROM public.inventory i
             WHERE COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
               AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
               AND i.quantity > 0
               AND (i.expiration_date IS NULL OR i.expiration_date > CURRENT_DATE)
             GROUP BY i.facility_id, i.medicine_id
        ),
        prog_reserved AS (
            SELECT op.facility_id, pm.medicine_id, COALESCE(SUM(pm.quantity_allocated), 0)::integer AS reserved_qty
              FROM public.program_medicines pm
              JOIN public.other_programs op ON op.id = pm.program_id
             WHERE op.status IN ('UPCOMING', 'ONGOING')
               AND pm.quantity_allocated > 0
             GROUP BY op.facility_id, pm.medicine_id
        )
        SELECT 1
          FROM medicine_alloc_totals mat
          LEFT JOIN cho_physical cp
            ON cp.facility_id = mat.facility_id AND cp.medicine_id = mat.medicine_id
          JOIN prog_reserved pr
            ON pr.facility_id = mat.facility_id AND pr.medicine_id = mat.medicine_id
         WHERE COALESCE(cp.physical_qty, 0) - pr.reserved_qty < mat.alloc_qty
    ) THEN
        RAISE EXCEPTION 'Allocated quantity exceeds unreserved CHO stock (units are reserved for active health programs).'
            USING errcode = 'P0001';
    END IF;

    FOR v_item IN
        SELECT ri.id, ri.medicine_id, ri.consumed_quantity
          FROM public.medicine_request_items ri
         WHERE ri.request_id = p_request_id
           AND ri.consumed_quantity > 0
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_request.facility_id::text || ':' || v_item.medicine_id::text, 0)
        );

        v_remaining_consumed := v_item.consumed_quantity;

        FOR v_bhs_batch IN
            SELECT i.id, i.quantity
              FROM public.inventory i
             WHERE i.facility_id = v_request.facility_id
               AND i.medicine_id = v_item.medicine_id
               AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
               AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
               AND i.quantity > 0
             ORDER BY i.expiration_date ASC, i.date_received ASC, i.id ASC
             FOR UPDATE
        LOOP
            EXIT WHEN v_remaining_consumed <= 0;
            v_take_consumed := LEAST(v_bhs_batch.quantity, v_remaining_consumed);

            UPDATE public.inventory
               SET quantity = quantity - v_take_consumed,
                   updated_at = pg_catalog.now()
             WHERE id = v_bhs_batch.id;

            v_remaining_consumed := v_remaining_consumed - v_take_consumed;
        END LOOP;

        IF (v_item.consumed_quantity - v_remaining_consumed) > 0 THEN
            INSERT INTO public.activity_logs (user_id, action, module, details)
            VALUES (
                v_caller_id,
                'Inventory Deducted',
                'Medicine Request',
                'Deducted ' || (v_item.consumed_quantity - v_remaining_consumed)
                    || ' past consumed units from facility ' || v_request.facility_id
                    || ' based on paper requisition.'
            );
        END IF;
    END LOOP;

    FOR v_allocation IN
        WITH allocation_rows AS (
            SELECT
                a.request_item_id,
                a.source_inventory_id,
                SUM(a.quantity)::integer AS quantity
              FROM jsonb_to_recordset(p_allocations) AS a(
                  request_item_id uuid,
                  source_inventory_id uuid,
                  quantity integer
              )
             GROUP BY a.request_item_id, a.source_inventory_id
        )
        SELECT
            ar.request_item_id,
            ar.source_inventory_id,
            ar.quantity,
            i.medicine_id,
            i.batch_number,
            i.expiration_date,
            i.po_number,
            i.unit_cost,
            i.brand_name,
            i.supplier_name,
            i.supplier_address,
            i.supplier_contact
          FROM allocation_rows ar
          JOIN public.inventory i ON i.id = ar.source_inventory_id
         ORDER BY i.expiration_date, i.date_received, i.id
    LOOP
        INSERT INTO public.facility_medicine_thresholds (facility_id, medicine_id, threshold, is_custom, updated_at)
        VALUES (v_request.facility_id, v_allocation.medicine_id, 50, false, pg_catalog.now())
        ON CONFLICT ON CONSTRAINT uq_facility_medicine_threshold DO NOTHING;

        INSERT INTO public.inventory (
            facility_id,
            medicine_id,
            quantity,
            batch_number,
            date_received,
            expiration_date,
            po_number,
            unit_cost,
            brand_name,
            supplier_name,
            supplier_address,
            supplier_contact,
            status,
            updated_at
        )
        VALUES (
            v_request.facility_id,
            v_allocation.medicine_id,
            v_allocation.quantity,
            v_allocation.batch_number,
            CURRENT_DATE,
            v_allocation.expiration_date,
            v_allocation.po_number,
            v_allocation.unit_cost,
            v_allocation.brand_name,
            v_allocation.supplier_name,
            v_allocation.supplier_address,
            v_allocation.supplier_contact,
            'ACTIVE',
            pg_catalog.now()
        )
        ON CONFLICT ON CONSTRAINT uq_inventory_facility_batch
        DO UPDATE SET
            quantity = public.inventory.quantity + excluded.quantity,
            date_received = LEAST(public.inventory.date_received, CURRENT_DATE),
            expiration_date = COALESCE(excluded.expiration_date, public.inventory.expiration_date),
            unit_cost = COALESCE(excluded.unit_cost, public.inventory.unit_cost),
            brand_name = COALESCE(excluded.brand_name, public.inventory.brand_name),
            status = 'ACTIVE',
            disposed_at = NULL,
            disposal_method = NULL,
            disposed_by = NULL,
            updated_at = pg_catalog.now()
        RETURNING id INTO v_destination_inventory_id;

        UPDATE public.inventory
           SET quantity = quantity - v_allocation.quantity,
               updated_at = pg_catalog.now()
         WHERE id = v_allocation.source_inventory_id;

        INSERT INTO public.medicine_request_fulfillments (
            request_id,
            request_item_id,
            source_inventory_id,
            destination_inventory_id,
            quantity,
            fulfilled_by
        )
        VALUES (
            p_request_id,
            v_allocation.request_item_id,
            v_allocation.source_inventory_id,
            v_destination_inventory_id,
            v_allocation.quantity,
            v_caller_id
        );
    END LOOP;

    UPDATE public.medicine_requests
       SET status = 'APPROVED',
           approved_by = v_caller_id,
           approved_at = pg_catalog.now(),
           remarks = NULLIF(pg_catalog.btrim(p_remarks), '')
     WHERE id = p_request_id;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        'Request Approved',
        'Medicine Request',
        'Approved and released medicine request ' || p_request_id
    );

    RETURN p_request_id;
END;
$function$;

-- ------------------------------------------------------------------------------
-- 6. Finding 4A: reject_medicine_request must only allow PENDING requests
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reject_medicine_request(
    p_request_id uuid,
    p_remarks text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_request public.medicine_requests%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL OR NOT (public.is_pharma_i() OR public.is_pharma_ii()) THEN
        RAISE EXCEPTION 'Only CHO pharmacists can reject medicine requests.' USING errcode = '42501';
    END IF;

    SELECT *
      INTO v_request
      FROM public.medicine_requests
     WHERE id = p_request_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Medicine request was not found.' USING errcode = 'P0002';
    END IF;

    IF v_request.status <> 'PENDING' THEN
        RAISE EXCEPTION 'Only pending medicine requests can be rejected.' USING errcode = '22023';
    END IF;

    UPDATE public.medicine_requests
       SET approved_by = auth.uid(),
           approved_at = pg_catalog.now(),
           remarks = NULLIF(pg_catalog.btrim(p_remarks), ''),
           status = 'REJECTED'
     WHERE id = p_request_id;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        auth.uid(),
        'Request Rejected',
        'Medicine Request',
        'Request Rejected for '
            || COALESCE((SELECT facility_name FROM public.facilities WHERE id = v_request.facility_id), 'facility')
            || ' (' || pg_catalog.upper(pg_catalog.left(v_request.id::text, 8)) || ').'
    );

    IF v_request.requested_by IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, title, message)
        VALUES (
            v_request.requested_by,
            'Request Rejected',
            'Your medicine request ' || pg_catalog.upper(pg_catalog.left(v_request.id::text, 8))
                || ' has been rejected by CHO.'
        );
    END IF;

    RETURN p_request_id;
END;
$function$;

-- ------------------------------------------------------------------------------
-- 7. Finding 2A (walk-in vs active CHO Other Program reservations)
-- ------------------------------------------------------------------------------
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
    RETURN public.dispense_walk_in(p_patient_id, p_items, p_prescribed_by, NULL::uuid);
END;
$function$;

-- ------------------------------------------------------------------------------
-- 8. Findings 3A & 3B: Stock return lifecycle integrity
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_stock_return_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_target_inventory_id uuid;
    v_current_qty integer;
    v_actor_id uuid;
    v_facility_name text;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.quantity IS NULL OR NEW.quantity <= 0 THEN
            RAISE EXCEPTION 'Return quantity must be a positive whole number.'
                USING errcode = '22023';
        END IF;

        IF NEW.source_inventory_id IS NOT NULL THEN
            SELECT i.id, i.quantity
              INTO v_target_inventory_id, v_current_qty
              FROM public.inventory i
             WHERE i.id = NEW.source_inventory_id
               AND i.facility_id = NEW.facility_id
             FOR UPDATE;
        END IF;

        IF v_target_inventory_id IS NULL THEN
            SELECT i.id, i.quantity
              INTO v_target_inventory_id, v_current_qty
              FROM public.inventory i
             WHERE i.facility_id = NEW.facility_id
               AND upper(pg_catalog.btrim(i.batch_number)) = upper(pg_catalog.btrim(NEW.lot_no))
               AND (NEW.medicine_id IS NULL OR i.medicine_id = NEW.medicine_id)
               AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
             ORDER BY i.quantity DESC, i.expiration_date ASC, i.id ASC
             LIMIT 1
             FOR UPDATE;
        END IF;

        IF v_target_inventory_id IS NULL THEN
            RAISE EXCEPTION 'Source inventory lot not found at facility for batch %.', COALESCE(NEW.lot_no, 'N/A')
                USING errcode = 'P0001';
        END IF;

        IF COALESCE(v_current_qty, 0) < NEW.quantity THEN
            RAISE EXCEPTION 'Return quantity (%) exceeds available stock (%) for batch %.',
                NEW.quantity, COALESCE(v_current_qty, 0), COALESCE(NEW.lot_no, 'N/A')
                USING errcode = '22003';
        END IF;

        UPDATE public.inventory
           SET quantity = quantity - NEW.quantity,
               updated_at = pg_catalog.now()
         WHERE id = v_target_inventory_id;

        v_actor_id := COALESCE(NEW.submitted_by_id, auth.uid());
        IF v_actor_id IS NOT NULL THEN
            INSERT INTO public.activity_logs (user_id, action, module, details)
            VALUES (
                v_actor_id,
                CASE WHEN NEW.status IN ('CONFIRMED', 'VERIFIED') THEN 'Stock Return Confirmed' ELSE 'Stock Return Submitted' END,
                'Stock Returns',
                'Submitted stock return ' || COALESCE(NEW.return_id, NEW.id::text)
                    || ' (Lot ' || NEW.lot_no || ': ' || NEW.quantity || ' units of ' || NEW.medicine_name || ').'
            );
        END IF;

        IF NEW.status = 'PENDING' THEN
            SELECT f.facility_name
              INTO v_facility_name
              FROM public.facilities f
             WHERE f.id = NEW.facility_id;

            INSERT INTO public.notifications (user_id, title, message)
            SELECT
                p.id,
                'New Stock Return Submitted',
                COALESCE(v_facility_name, 'Barangay Health Center')
                    || ' submitted return ' || COALESCE(NEW.return_id, NEW.id::text)
                    || ' for ' || NEW.quantity || ' unit(s) of ' || NEW.medicine_name
                    || ' (Lot: ' || NEW.lot_no || ').'
              FROM public.profiles p
             WHERE p.role IN ('PHARMA_I', 'PHARMA_II')
               AND p.status = 'ACTIVE';
        END IF;

        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.status IS DISTINCT FROM NEW.status THEN
            IF OLD.status IN ('PENDING', 'RECEIVED') AND NEW.status IN ('CANCELLED', 'REJECTED') THEN
                IF COALESCE(NEW.source_inventory_id, OLD.source_inventory_id) IS NOT NULL THEN
                    SELECT i.id
                      INTO v_target_inventory_id
                      FROM public.inventory i
                     WHERE i.id = COALESCE(NEW.source_inventory_id, OLD.source_inventory_id)
                       AND i.facility_id = OLD.facility_id
                     FOR UPDATE;
                END IF;

                IF v_target_inventory_id IS NULL THEN
                    SELECT i.id
                      INTO v_target_inventory_id
                      FROM public.inventory i
                     WHERE i.facility_id = OLD.facility_id
                       AND upper(pg_catalog.btrim(i.batch_number)) = upper(pg_catalog.btrim(OLD.lot_no))
                       AND (OLD.medicine_id IS NULL OR i.medicine_id = OLD.medicine_id)
                     ORDER BY i.expiration_date ASC, i.id ASC
                     LIMIT 1
                     FOR UPDATE;
                END IF;

                IF v_target_inventory_id IS NOT NULL AND OLD.quantity > 0 THEN
                    UPDATE public.inventory
                       SET quantity = quantity + OLD.quantity,
                           status = CASE WHEN COALESCE(status, 'ACTIVE') = 'DISPOSED' THEN 'ACTIVE' ELSE status END,
                           updated_at = pg_catalog.now()
                     WHERE id = v_target_inventory_id;
                END IF;

                v_actor_id := COALESCE(auth.uid(), OLD.submitted_by_id);
                IF v_actor_id IS NOT NULL THEN
                    INSERT INTO public.activity_logs (user_id, action, module, details)
                    VALUES (
                        v_actor_id,
                        CASE WHEN NEW.status = 'CANCELLED' THEN 'Stock Return Cancelled' ELSE 'Stock Return Rejected' END,
                        'Stock Returns',
                        'Stock return ' || COALESCE(NEW.return_id, NEW.id::text)
                            || ' marked ' || NEW.status || '; restored ' || OLD.quantity || ' units to facility lot ' || OLD.lot_no || '.'
                    );
                END IF;
            ELSIF NEW.status IN ('CONFIRMED', 'VERIFIED') THEN
                v_actor_id := COALESCE(NEW.confirmed_by_id, auth.uid());
                IF v_actor_id IS NOT NULL THEN
                    INSERT INTO public.activity_logs (user_id, action, module, details)
                    VALUES (
                        v_actor_id,
                        'Stock Return Confirmed',
                        'Stock Returns',
                        'Confirmed stock return ' || COALESCE(NEW.return_id, NEW.id::text)
                            || ' (Lot ' || NEW.lot_no || ': ' || NEW.quantity || ' units of ' || NEW.medicine_name || ').'
                    );
                END IF;
            END IF;
        END IF;

        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$function$;

-- ------------------------------------------------------------------------------
-- 9. Finding 5A: Harden manual dispensing + add idempotent RPC wrapper
-- ------------------------------------------------------------------------------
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
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'An active account is required to add manual patient records.'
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

CREATE OR REPLACE FUNCTION public.add_patient_manual_dispensing_record_idempotent(
    p_operation_id uuid,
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
    v_existing_tx_id uuid;
    v_first_id uuid;
    v_existing_record_type text;
    v_result jsonb;
BEGIN
    v_existing_tx_id := private.claim_offline_operation(p_operation_id, 'PATIENT_MANUAL_DISPENSING');
    IF v_existing_tx_id IS NOT NULL THEN
        SELECT md.id, md.record_type
          INTO v_first_id, v_existing_record_type
          FROM public.medicine_dispensing md
         WHERE md.dispensing_transaction_id = v_existing_tx_id
         ORDER BY md.id
         LIMIT 1;

        RETURN jsonb_build_object(
            'id', v_first_id,
            'transaction_id', v_existing_tx_id,
            'record_type', COALESCE(v_existing_record_type, p_record_type, 'HISTORY_ONLY')
        );
    END IF;

    v_result := public.add_patient_manual_dispensing_record(
        p_patient_id,
        p_medicine_id,
        p_needed_quantity,
        p_quantity,
        p_dispensing_facility_id,
        p_prescribed_by,
        p_manual_dispensed_by,
        p_dispense_date,
        p_record_type
    );

    UPDATE private.offline_operation_receipts
       SET result_id = (v_result->>'transaction_id')::uuid
     WHERE user_id = auth.uid()
       AND operation_id = p_operation_id;

    RETURN v_result;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.add_patient_manual_dispensing_record_idempotent(
    uuid, uuid, uuid, integer, integer, uuid, text, text, date, text
) TO authenticated;

-- ------------------------------------------------------------------------------
-- 10. Finding 5B: Prevent lost updates in update_inventory_batch_delta via delta
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_inventory_batch_delta(
    p_inventory_id uuid,
    p_supplier_id uuid,
    p_quantity integer,
    p_threshold integer,
    p_batch_number text,
    p_date_received date,
    p_expiration_date date,
    p_po_number text DEFAULT NULL::text,
    p_unit_cost numeric DEFAULT NULL::numeric,
    p_brand_name text DEFAULT NULL::text,
    p_supplier_name text DEFAULT NULL::text,
    p_supplier_address text DEFAULT NULL::text,
    p_supplier_contact text DEFAULT NULL::text,
    p_original_quantity integer DEFAULT NULL::integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_caller_id uuid;
    v_existing public.inventory%ROWTYPE;
    v_delta integer;
    v_next_quantity integer;
BEGIN
    SELECT p.id
      INTO v_caller_id
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = auth.uid()
       AND p.role IN ('PHARMA_I', 'PHARMA_II')
       AND p.status = 'ACTIVE'
       AND f.status = 'ACTIVE'
       AND f.facility_type = 'CHO';

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Only active CHO pharmacy staff can update inventory batches.'
            USING errcode = '42501';
    END IF;

    IF p_quantity IS NULL OR p_quantity < 0 THEN
        RAISE EXCEPTION 'Quantity must be zero or higher.'
            USING errcode = '22023';
    END IF;

    IF p_threshold IS NOT NULL AND p_threshold < 0 THEN
        RAISE EXCEPTION 'Threshold must be zero or higher.'
            USING errcode = '22023';
    END IF;

    IF NULLIF(pg_catalog.btrim(COALESCE(p_batch_number, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Batch number is required.'
            USING errcode = '22023';
    END IF;

    IF p_date_received IS NULL OR p_expiration_date IS NULL THEN
        RAISE EXCEPTION 'Date received and expiration date are required.'
            USING errcode = '22023';
    END IF;

    IF p_expiration_date <= p_date_received THEN
        RAISE EXCEPTION 'Expiration date must be later than date received.'
            USING errcode = '22023';
    END IF;

    SELECT *
      INTO v_existing
      FROM public.inventory i
     WHERE i.id = p_inventory_id
     FOR UPDATE;

    IF v_existing.id IS NULL THEN
        RAISE EXCEPTION 'Inventory batch not found.'
            USING errcode = 'P0001';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(v_existing.facility_id::text || ':' || v_existing.medicine_id::text, 0)
    );

    IF p_original_quantity IS NOT NULL THEN
        v_delta := p_quantity - p_original_quantity;
        v_next_quantity := v_existing.quantity + v_delta;
        IF v_next_quantity < 0 THEN
            RAISE EXCEPTION 'Stock adjustment (% units) would reduce current batch quantity (% units) below zero.',
                v_delta, v_existing.quantity
                USING errcode = '22003';
        END IF;
    ELSE
        v_next_quantity := p_quantity;
    END IF;

    IF p_threshold IS NOT NULL THEN
        INSERT INTO public.facility_medicine_thresholds (facility_id, medicine_id, threshold, is_custom, updated_at)
        VALUES (v_existing.facility_id, v_existing.medicine_id, p_threshold, true, pg_catalog.now())
        ON CONFLICT ON CONSTRAINT uq_facility_medicine_threshold
        DO UPDATE SET
            threshold = EXCLUDED.threshold,
            is_custom = true,
            updated_at = pg_catalog.now();
    END IF;

    UPDATE public.inventory
       SET quantity = v_next_quantity,
           batch_number = pg_catalog.upper(pg_catalog.btrim(p_batch_number)),
           date_received = p_date_received,
           expiration_date = p_expiration_date,
           po_number = COALESCE(p_po_number, po_number),
           unit_cost = COALESCE(p_unit_cost, unit_cost),
           brand_name = COALESCE(p_brand_name, brand_name),
           supplier_name = COALESCE(p_supplier_name, supplier_name),
           supplier_address = COALESCE(p_supplier_address, supplier_address),
           supplier_contact = COALESCE(p_supplier_contact, supplier_contact),
           updated_at = pg_catalog.now()
     WHERE id = p_inventory_id;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_caller_id,
        'Stock Updated',
        'Inventory',
        'Updated inventory batch ' || pg_catalog.upper(pg_catalog.btrim(p_batch_number))
            || ': ' || v_next_quantity || ' units.'
    );

    RETURN p_inventory_id;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.update_inventory_batch_delta(
    uuid, uuid, integer, integer, text, date, date, text, numeric, text, text, text, text, integer
) TO authenticated;

NOTIFY pgrst, 'reload schema';
