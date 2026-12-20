-- Password Reset UX Hardening:
-- 1. check_password_reset_eligibility(p_email): verifies an email belongs to an
--    existing, ACTIVE PRDS account before sending a recovery link (returns only
--    a minimal status code: ELIGIBLE | NOT_FOUND | PENDING | INACTIVE).
-- 2. check_password_reset_completed(p_email, p_requested_at): allows PRDS Desktop
--    to detect when the user has completed their password reset in an external
--    browser, stopping the 2-minute countdown and showing a confirmation card.

CREATE OR REPLACE FUNCTION public.check_password_reset_eligibility(
    p_email text
)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_email text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')));
    v_user_id uuid;
    v_profile_status text;
BEGIN
    IF v_email = '' THEN
        RETURN 'NOT_FOUND';
    END IF;

    SELECT u.id
      INTO v_user_id
      FROM auth.users u
     WHERE pg_catalog.lower(COALESCE(u.email, '')) = v_email
       AND u.deleted_at IS NULL
     LIMIT 1;

    IF v_user_id IS NULL THEN
        RETURN 'NOT_FOUND';
    END IF;

    SELECT p.status::text
      INTO v_profile_status
      FROM public.profiles p
     WHERE p.id = v_user_id
     LIMIT 1;

    IF v_profile_status IS NULL THEN
        RETURN 'NOT_FOUND';
    END IF;

    IF v_profile_status = 'ACTIVE' THEN
        RETURN 'ELIGIBLE';
    ELSIF v_profile_status = 'PENDING' THEN
        RETURN 'PENDING';
    ELSE
        RETURN 'INACTIVE';
    END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.check_password_reset_completed(
    p_email text,
    p_requested_at timestamptz
)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_email text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')));
    v_user_id uuid;
    v_recovery_sent_at timestamptz;
    v_completed_meta_raw text;
    v_completed_meta_at timestamptz;
    v_completed boolean := false;
BEGIN
    IF v_email = '' OR p_requested_at IS NULL THEN
        RETURN false;
    END IF;

    SELECT u.id,
           u.recovery_sent_at,
           u.raw_user_meta_data ->> 'password_reset_completed_at'
      INTO v_user_id, v_recovery_sent_at, v_completed_meta_raw
      FROM auth.users u
     WHERE pg_catalog.lower(COALESCE(u.email, '')) = v_email
       AND u.deleted_at IS NULL
     LIMIT 1;

    IF v_user_id IS NULL THEN
        RETURN false;
    END IF;

    -- Signal 1: Atomic metadata timestamp written ONLY inside updateUser({ password })
    -- when the user clicks "Update Password" and Supabase saves the new password.
    IF NULLIF(pg_catalog.btrim(COALESCE(v_completed_meta_raw, '')), '') IS NOT NULL THEN
        BEGIN
            v_completed_meta_at := v_completed_meta_raw::timestamptz;
            IF v_completed_meta_at > p_requested_at THEN
                RETURN true;
            END IF;
        EXCEPTION WHEN others THEN
            -- Ignore malformed metadata timestamp
        END;
    END IF;

    -- Signal 2: Explicit 'Password Changed' audit entry inserted after recovery_sent_at
    IF v_recovery_sent_at IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1
              FROM public.activity_logs al
             WHERE al.user_id = v_user_id
               AND al.action = 'Password Changed'
               AND al.created_at > v_recovery_sent_at
        )
          INTO v_completed;
    END IF;

    RETURN COALESCE(v_completed, false);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.check_password_reset_eligibility(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.check_password_reset_completed(text, timestamptz) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.log_own_password_change() TO authenticated, service_role;

