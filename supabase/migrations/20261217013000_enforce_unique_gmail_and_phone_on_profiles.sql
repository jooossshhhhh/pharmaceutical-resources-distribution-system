-- 1. Remove the unused typo account (karljosephmalayao@gmail.con) and
--    reactivate the real Google account (karljosephmalayao@gmail.com).
DELETE FROM public.notifications
WHERE user_id = '88c9d981-c239-437d-bfcd-ebbc9ce3d66f'::uuid;

DELETE FROM public.activity_logs
WHERE user_id = '88c9d981-c239-437d-bfcd-ebbc9ce3d66f'::uuid;

DELETE FROM public.profiles
WHERE id = '88c9d981-c239-437d-bfcd-ebbc9ce3d66f'::uuid
  AND lower(btrim(email)) = 'karljosephmalayao@gmail.con';

DELETE FROM auth.users
WHERE id = '88c9d981-c239-437d-bfcd-ebbc9ce3d66f'::uuid
  AND lower(btrim(email)) = 'karljosephmalayao@gmail.con';

UPDATE public.profiles
SET status = 'ACTIVE'
WHERE id = 'f33b2f87-7b36-46de-8ae7-58e9e63aa067'::uuid
  AND lower(btrim(email)) = 'karljosephmalayao@gmail.com';

-- 2. Normalize existing profile emails to lowercase trimmed format.
UPDATE public.profiles
SET email = lower(btrim(email))
WHERE email IS NOT NULL
  AND email <> lower(btrim(email));

-- 3. Enforce case-insensitive unique email and normalized unique phone number.
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_lower_unique
  ON public.profiles (lower(btrim(email)))
  WHERE email IS NOT NULL AND btrim(email) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_phone_unique
  ON public.profiles (regexp_replace(phone_number, '\D', '', 'g'))
  WHERE phone_number IS NOT NULL AND regexp_replace(phone_number, '\D', '', 'g') <> '';

-- 4. Normalize email and block common Gmail domain typos at the DB layer.
CREATE OR REPLACE FUNCTION public.normalize_profile_contact_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  cleaned_email text;
BEGIN
  IF NEW.email IS NOT NULL THEN
    cleaned_email := lower(btrim(NEW.email));
    IF cleaned_email <> '' THEN
      IF cleaned_email ~ '@(gmail\.con|gamil\.com|gmial\.com|gmal\.com|gnail\.com|gmail\.co)$' THEN
        RAISE EXCEPTION 'Invalid Gmail address domain: %. Please use a valid @gmail.com address.', cleaned_email
          USING ERRCODE = '22023';
      END IF;
      NEW.email := cleaned_email;
    END IF;
  END IF;

  IF NEW.phone_number IS NOT NULL THEN
    NEW.phone_number := btrim(NEW.phone_number);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_profile_contact_fields ON public.profiles;
CREATE TRIGGER trg_normalize_profile_contact_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_profile_contact_fields();

