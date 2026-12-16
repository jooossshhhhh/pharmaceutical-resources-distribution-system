-- Automatically record an immutable activity_logs entry whenever a CHO or BHW
-- user updates a dispensing record's follow-up schedule or referral destination.

CREATE OR REPLACE FUNCTION public.log_dispensing_follow_up_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
  v_patient_name text;
  v_medicine_name text;
  v_target_facility text;
  v_details text;
BEGIN
  IF NEW.voided_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF OLD.follow_up_action IS NOT DISTINCT FROM NEW.follow_up_action
     AND OLD.follow_up_date IS NOT DISTINCT FROM NEW.follow_up_date
     AND OLD.referred_facility_id IS NOT DISTINCT FROM NEW.referred_facility_id THEN
    RETURN NEW;
  END IF;

  v_actor_id := COALESCE(auth.uid(), NEW.dispensed_by);
  IF v_actor_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT NULLIF(pg_catalog.btrim(concat_ws(' ', p.first_name, p.last_name)), '')
    INTO v_patient_name
    FROM public.patients p
   WHERE p.id = NEW.patient_id;

  SELECT m.generic_name
    INTO v_medicine_name
    FROM public.medicines m
   WHERE m.id = NEW.medicine_id;

  IF NEW.follow_up_action = 'REFER_TO_BARANGAY' AND NEW.referred_facility_id IS NOT NULL THEN
    SELECT f.facility_name
      INTO v_target_facility
      FROM public.facilities f
     WHERE f.id = NEW.referred_facility_id;

    v_details := format(
      'Updated follow-up for %s (%s): referred remaining claim to %s.',
      COALESCE(v_patient_name, 'Patient'),
      COALESCE(v_medicine_name, 'Medicine'),
      COALESCE(v_target_facility, 'designated health facility')
    );
  ELSIF NEW.follow_up_action = 'SCHEDULE_RETURN' AND NEW.follow_up_date IS NOT NULL THEN
    v_details := format(
      'Updated follow-up for %s (%s): scheduled return on %s.',
      COALESCE(v_patient_name, 'Patient'),
      COALESCE(v_medicine_name, 'Medicine'),
      to_char(NEW.follow_up_date, 'YYYY-MM-DD')
    );
  ELSE
    v_details := format(
      'Updated follow-up plan for %s (%s).',
      COALESCE(v_patient_name, 'Patient'),
      COALESCE(v_medicine_name, 'Medicine')
    );
  END IF;

  INSERT INTO public.activity_logs (user_id, action, module, details)
  VALUES (v_actor_id, 'Follow-up Updated', 'Dispensing', v_details);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_dispensing_follow_up_update ON public.medicine_dispensing;
CREATE TRIGGER trg_log_dispensing_follow_up_update
  AFTER UPDATE ON public.medicine_dispensing
  FOR EACH ROW
  EXECUTE FUNCTION public.log_dispensing_follow_up_update();

