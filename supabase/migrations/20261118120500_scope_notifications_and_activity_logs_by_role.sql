-- Migration: Scope notifications and activity_logs visibility so only Pharmacist II
-- can view/filter across all roles, while Pharmacist I and BHW see only their own rows.

CREATE OR REPLACE FUNCTION public.get_visible_notifications()
RETURNS TABLE(
  id uuid,
  user_id uuid,
  title text,
  message text,
  is_read boolean,
  created_at timestamp with time zone,
  recipient_first_name text,
  recipient_last_name text,
  recipient_email text,
  recipient_phone_number text,
  recipient_role public.user_role,
  recipient_facility_id uuid,
  facility_name text,
  facility_code text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH current_profile AS (
    SELECT id, role, status
      FROM public.profiles
     WHERE id = auth.uid()
  ), visible_rows AS (
    SELECT
      n.id,
      n.user_id,
      n.title,
      n.message,
      n.is_read,
      n.created_at,
      p.first_name AS recipient_first_name,
      p.last_name AS recipient_last_name,
      p.email AS recipient_email,
      p.phone_number AS recipient_phone_number,
      p.role AS recipient_role,
      p.facility_id AS recipient_facility_id,
      f.facility_name,
      f.facility_code,
      cp.id AS current_profile_id,
      cp.role AS current_role
    FROM public.notifications n
    JOIN public.profiles p ON p.id = n.user_id
    LEFT JOIN public.facilities f ON f.id = p.facility_id
    CROSS JOIN current_profile cp
    WHERE cp.status = 'ACTIVE'
  )
  SELECT
    id,
    user_id,
    title,
    message,
    is_read,
    created_at,
    recipient_first_name,
    recipient_last_name,
    recipient_email,
    recipient_phone_number,
    recipient_role,
    recipient_facility_id,
    facility_name,
    facility_code
  FROM visible_rows
  WHERE
    user_id = current_profile_id
    OR current_role = 'PHARMA_II'
  ORDER BY created_at DESC;
$function$;

REVOKE ALL ON FUNCTION public.get_visible_notifications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_visible_notifications() TO authenticated;

DROP POLICY IF EXISTS "role_scoped_view_logs" ON public.activity_logs;

CREATE POLICY "role_scoped_view_logs"
ON public.activity_logs
FOR SELECT
TO authenticated
USING (
  public.is_pharma_ii()
  OR (
    (public.is_pharma_i() OR public.is_bhw())
    AND user_id = (SELECT auth.uid())
  )
);

