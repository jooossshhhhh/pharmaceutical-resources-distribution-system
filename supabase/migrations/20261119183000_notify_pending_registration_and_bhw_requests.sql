-- ============================================================================
-- Notifications for:
-- 1. Pharmacist II when a newly registered user enters PENDING approval
-- 2. CHO Pharmacists (PHARMA_I & PHARMA_II) when a BHW submits a medicine request
-- ============================================================================

CREATE OR REPLACE FUNCTION public.submit_bhw_medicine_request(p_items jsonb, p_remarks text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_available_quantity bigint;
    v_facility_id uuid;
    v_facility_name text;
    v_item record;
    v_item_count integer;
    v_lock record;
    v_physical_quantity bigint;
    v_profile_id uuid;
    v_requester_name text;
    v_request_id uuid;
    v_request_reserved bigint;
    v_program_reserved bigint;
    v_reserved_quantity bigint;
BEGIN
    SELECT p.id,
           p.facility_id,
           NULLIF(pg_catalog.btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
           f.facility_name
      INTO v_profile_id, v_facility_id, v_requester_name, v_facility_name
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

    FOR v_lock IN
        SELECT f.id AS cho_facility_id, item.medicine_id
          FROM public.facilities f
          CROSS JOIN (
              SELECT DISTINCT x.medicine_id
                FROM jsonb_to_recordset(p_items) AS x(medicine_id uuid)
          ) item
         WHERE f.facility_type = 'CHO'
           AND f.status = 'ACTIVE'
         ORDER BY f.id, item.medicine_id
    LOOP
        PERFORM pg_catalog.pg_advisory_xact_lock(
            pg_catalog.hashtextextended(v_lock.cho_facility_id::text || ':' || v_lock.medicine_id::text, 0)
        );
    END LOOP;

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

    v_item_count := jsonb_array_length(p_items);

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        v_profile_id,
        'Medicine Request Submitted',
        'Medicine Request',
        'Submitted medicine request ' || v_request_id
    );

    INSERT INTO public.notifications (user_id, title, message)
    SELECT
        p.id,
        'New Medicine Request',
        'Barangay medicine request #RQ-' || pg_catalog.upper(pg_catalog.substr(v_request_id::text, 1, 8))
            || ' from ' || COALESCE(v_facility_name, 'Barangay Health Center')
            || ' (' || v_item_count || CASE WHEN v_item_count = 1 THEN ' item' ELSE ' items' END || ')'
            || ' was submitted by ' || COALESCE(v_requester_name, 'Barangay Health Worker')
            || ' and is awaiting CHO review.'
      FROM public.profiles p
     WHERE p.role IN ('PHARMA_I', 'PHARMA_II')
       AND p.status = 'ACTIVE';

    RETURN v_request_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_bhw_medicine_request(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_bhw_medicine_request(jsonb, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.notify_pharma_ii_on_pending_registration()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_contact text;
    v_facility_name text;
    v_full_name text;
    v_role_label text;
    v_message text;
BEGIN
    IF NEW.status <> 'PENDING' OR NEW.facility_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE'
       AND OLD.status = 'PENDING'
       AND OLD.facility_id IS NOT NULL THEN
        RETURN NEW;
    END IF;

    SELECT f.facility_name
      INTO v_facility_name
      FROM public.facilities f
     WHERE f.id = NEW.facility_id;

    v_full_name := COALESCE(
        NULLIF(pg_catalog.btrim(concat_ws(' ', NEW.first_name, NEW.last_name)), ''),
        'A new user'
    );
    v_contact := COALESCE(NULLIF(pg_catalog.btrim(NEW.email), ''), NULLIF(pg_catalog.btrim(NEW.phone_number), ''), 'No contact');
    v_role_label := CASE NEW.role::text
        WHEN 'PHARMA_II' THEN 'Pharmacist II'
        WHEN 'PHARMA_I' THEN 'Pharmacist I'
        WHEN 'BHW' THEN 'Barangay Health Worker'
        ELSE COALESCE(NEW.role::text, 'Staff')
    END;

    v_message := v_full_name
        || ' (' || v_contact || ') registered as ' || v_role_label
        || ' for ' || COALESCE(v_facility_name, 'assigned facility')
        || ' and is awaiting credential review and account approval.';

    INSERT INTO public.notifications (user_id, title, message)
    SELECT
        p.id,
        'Account Registration Pending Approval',
        v_message
      FROM public.profiles p
     WHERE p.role = 'PHARMA_II'
       AND p.status = 'ACTIVE'
       AND p.id <> NEW.id
       AND NOT EXISTS (
           SELECT 1
             FROM public.notifications n
            WHERE n.user_id = p.id
              AND n.title = 'Account Registration Pending Approval'
              AND n.message = v_message
       );

    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_pharma_ii_on_pending_registration() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_profile_pending_registration_notify ON public.profiles;
CREATE TRIGGER on_profile_pending_registration_notify
AFTER INSERT OR UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.notify_pharma_ii_on_pending_registration();

NOTIFY pgrst, 'reload schema';

