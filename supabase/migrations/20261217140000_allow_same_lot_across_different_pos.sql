-- Allow the same manufacturer lot/batch number to be recorded under different Purchase Orders (POs)
-- while still preventing duplicate (facility_id, medicine_id, batch_number, po_number) rows.
-- Also updates approve_and_release_medicine_request to use the new PO-aware unique index.

ALTER TABLE public.inventory
  DROP CONSTRAINT IF EXISTS uq_inventory_facility_batch;

CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_facility_batch_po
  ON public.inventory (facility_id, medicine_id, batch_number, COALESCE(po_number, ''));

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
    v_facility_name text;
BEGIN
    SELECT p.id
      INTO v_caller_id
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = auth.uid()
       AND p.role IN ('PHARMA_I', 'PHARMA_II')
       AND p.status = 'ACTIVE'
       AND f.facility_type = 'CHO'
       AND f.status = 'ACTIVE';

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
        ON CONFLICT (facility_id, medicine_id, batch_number, COALESCE(po_number, ''))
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

    IF COALESCE(v_request.request_source, 'SYSTEM') = 'SYSTEM' THEN
        SELECT f.facility_name
          INTO v_facility_name
          FROM public.facilities f
         WHERE f.id = v_request.facility_id;

        INSERT INTO public.notifications (user_id, title, message)
        SELECT DISTINCT
            recipient.id,
            'Medicine Request Approved',
            'Medicine request #RQ-' || pg_catalog.upper(pg_catalog.substr(p_request_id::text, 1, 8))
                || ' for ' || COALESCE(v_facility_name, 'Barangay Health Center')
                || ' has been approved and released by CHO. Confirm receipt once supplies arrive.'
          FROM public.profiles recipient
         WHERE recipient.status = 'ACTIVE'
           AND (
               recipient.id = v_request.requested_by
               OR (recipient.role = 'BHW' AND recipient.facility_id = v_request.facility_id)
           );
    END IF;

    RETURN p_request_id;
END;
$function$;

