-- ============================================================================
-- Allow explicitly clearing optional batch metadata in update_inventory_batch_delta
-- Empty string ('') clears text metadata (po_number, brand_name, supplier_*);
-- negative numeric sentinel (p_unit_cost < 0) clears unit_cost back to NULL.
-- Leaving a parameter NULL continues to preserve the existing stored value via COALESCE.
-- ============================================================================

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
           po_number = CASE WHEN p_po_number = '' THEN NULL ELSE COALESCE(p_po_number, po_number) END,
           unit_cost = CASE WHEN p_unit_cost IS NOT NULL AND p_unit_cost < 0 THEN NULL ELSE COALESCE(p_unit_cost, unit_cost) END,
           brand_name = CASE WHEN p_brand_name = '' THEN NULL ELSE COALESCE(p_brand_name, brand_name) END,
           supplier_name = CASE WHEN p_supplier_name = '' THEN NULL ELSE COALESCE(p_supplier_name, supplier_name) END,
           supplier_address = CASE WHEN p_supplier_address = '' THEN NULL ELSE COALESCE(p_supplier_address, supplier_address) END,
           supplier_contact = CASE WHEN p_supplier_contact = '' THEN NULL ELSE COALESCE(p_supplier_contact, supplier_contact) END,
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

