-- ============================================================================
-- Real-time Critical & Low Stock Notifications for CHO (all facilities)
-- and BHW (own assigned Barangay Health Center only).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.evaluate_facility_medicine_stock_alert(
    p_facility_id uuid,
    p_medicine_id uuid
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_facility_name text;
    v_med_label text;
    v_lot_count bigint := 0;
    v_usable_qty bigint := 0;
    v_threshold integer := 50;
    v_critical_cutoff integer := 1;
    v_severity text;
    v_title text;
    v_dedup_prefix text;
    v_message text;
    v_today_manila date := (pg_catalog.now() AT TIME ZONE 'Asia/Manila')::date;
BEGIN
    IF p_facility_id IS NULL OR p_medicine_id IS NULL THEN
        RETURN;
    END IF;

    SELECT f.facility_name
      INTO v_facility_name
      FROM public.facilities f
     WHERE f.id = p_facility_id
       AND f.status = 'ACTIVE';

    IF v_facility_name IS NULL THEN
        RETURN;
    END IF;

    SELECT pg_catalog.btrim(
               m.generic_name || COALESCE(' ' || NULLIF(pg_catalog.btrim(m.dosage), ''), '')
           )
      INTO v_med_label
      FROM public.medicines m
     WHERE m.id = p_medicine_id;

    IF v_med_label IS NULL OR v_med_label = '' THEN
        RETURN;
    END IF;

    SELECT COUNT(*)::bigint,
           COALESCE(
               SUM(
                   CASE
                       WHEN COALESCE(i.quantity, 0) > 0
                            AND (i.expiration_date IS NULL OR i.expiration_date > CURRENT_DATE)
                       THEN i.quantity
                       ELSE 0
                   END
               ),
               0
           )::bigint
      INTO v_lot_count, v_usable_qty
      FROM public.inventory i
     WHERE i.facility_id = p_facility_id
       AND i.medicine_id = p_medicine_id
       AND COALESCE(i.status, 'ACTIVE') <> 'DISPOSED'
       AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
       AND i.origin_facility_id IS NULL
       AND COALESCE(i.po_number, '') NOT LIKE 'RET-%';

    IF COALESCE(v_lot_count, 0) = 0 THEN
        RETURN;
    END IF;

    SELECT COALESCE(fmt.threshold, 50)
      INTO v_threshold
      FROM public.facility_medicine_thresholds fmt
     WHERE fmt.facility_id = p_facility_id
       AND fmt.medicine_id = p_medicine_id
     LIMIT 1;

    v_threshold := COALESCE(v_threshold, 50);
    IF v_threshold <= 0 THEN
        RETURN;
    END IF;

    v_critical_cutoff := GREATEST(1, FLOOR(v_threshold * 0.25)::integer);

    IF v_usable_qty = 0 OR v_usable_qty <= v_critical_cutoff THEN
        v_severity := 'CRITICAL';
        v_title := 'Critical Low Stock Alert';
    ELSIF v_usable_qty <= v_threshold THEN
        v_severity := 'LOW';
        v_title := 'Low Stock Alert';
    ELSE
        RETURN;
    END IF;

    v_dedup_prefix := v_med_label || ' at ' || v_facility_name || ' is ';
    v_message := v_dedup_prefix
        || CASE WHEN v_severity = 'CRITICAL' THEN 'critically low' ELSE 'low' END
        || ' (' || v_usable_qty || ' usable units left vs threshold of ' || v_threshold || ').';

    -- Notify all active CHO pharmacy staff (across CHO + every Barangay Health Center),
    -- and notify active BHW staff ONLY when the alert belongs to their own assigned facility.
    INSERT INTO public.notifications (user_id, title, message)
    SELECT
        p.id,
        v_title,
        v_message
      FROM public.profiles p
     WHERE p.status = 'ACTIVE'
       AND (
           p.role IN ('PHARMA_I', 'PHARMA_II')
           OR (p.role = 'BHW' AND p.facility_id = p_facility_id)
       )
       AND NOT EXISTS (
           SELECT 1
             FROM public.notifications n
            WHERE n.user_id = p.id
              AND n.title = v_title
              AND (n.created_at AT TIME ZONE 'Asia/Manila')::date = v_today_manila
              AND pg_catalog.left(n.message, pg_catalog.length(v_dedup_prefix)) = v_dedup_prefix
       );
END;
$function$;

REVOKE ALL ON FUNCTION public.evaluate_facility_medicine_stock_alert(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_on_inventory_stock_alert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    IF COALESCE(NEW.intake_type, 'PROCUREMENT') = 'RETURN' OR NEW.origin_facility_id IS NOT NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE'
       AND (OLD.facility_id IS DISTINCT FROM NEW.facility_id OR OLD.medicine_id IS DISTINCT FROM NEW.medicine_id) THEN
        PERFORM public.evaluate_facility_medicine_stock_alert(OLD.facility_id, OLD.medicine_id);
    END IF;

    PERFORM public.evaluate_facility_medicine_stock_alert(NEW.facility_id, NEW.medicine_id);
    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_inventory_stock_alert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_inventory_low_critical_stock_notify ON public.inventory;
CREATE TRIGGER trg_inventory_low_critical_stock_notify
AFTER INSERT OR UPDATE OF quantity, status, expiration_date, intake_type, facility_id, medicine_id ON public.inventory
FOR EACH ROW
EXECUTE FUNCTION public.notify_on_inventory_stock_alert();

CREATE OR REPLACE FUNCTION public.notify_on_threshold_stock_alert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    PERFORM public.evaluate_facility_medicine_stock_alert(NEW.facility_id, NEW.medicine_id);
    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_threshold_stock_alert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_threshold_low_critical_stock_notify ON public.facility_medicine_thresholds;
CREATE TRIGGER trg_threshold_low_critical_stock_notify
AFTER INSERT OR UPDATE OF threshold ON public.facility_medicine_thresholds
FOR EACH ROW
EXECUTE FUNCTION public.notify_on_threshold_stock_alert();

-- Idempotent initial scan so CHO & owning BHWs receive alerts for existing critical/low stocks today
DO $$
DECLARE
    v_pair record;
BEGIN
    FOR v_pair IN
        SELECT DISTINCT i.facility_id, i.medicine_id
          FROM public.inventory i
         WHERE COALESCE(i.status, 'ACTIVE') <> 'DISPOSED'
           AND COALESCE(i.intake_type, 'PROCUREMENT') <> 'RETURN'
           AND i.origin_facility_id IS NULL
           AND COALESCE(i.po_number, '') NOT LIKE 'RET-%'
    LOOP
        PERFORM public.evaluate_facility_medicine_stock_alert(v_pair.facility_id, v_pair.medicine_id);
    END LOOP;
END
$$;

NOTIFY pgrst, 'reload schema';

