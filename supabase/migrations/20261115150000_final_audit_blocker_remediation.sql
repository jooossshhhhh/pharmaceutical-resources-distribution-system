-- ==============================================================================
-- Migration: 20261115150000_final_audit_blocker_remediation.sql
-- Purpose: Remediate all database findings and new issues from
--   Fix Verification Report - 2026-11-15.md:
--   - #NEW-1 / C-6: Ensure profiles.has_passcode & passcode_updated_at exist
--   - AUD4-3: Add facility_id to deleted_items_log + scope BHW SELECT RLS
--   - B-1 / 2A: Subtract PENDING CHO request reservations in dispense_walk_in
--   - #NEW-5: Preserve non-restoration of RECONCILED stock deficits on void
--   - B-5: Serialize CHO allocations/requests with FOR UPDATE + advisory locks
--   - AUD4-7: Enforce active CHO facility check in approve_and_release & reconcile
--   - A-7: Add idempotent offline RPC wrappers for confirm & reject requests
--   - AUD4-8: Pin SET search_path TO '' across remaining SECURITY DEFINER procs
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Passcode status columns on public.profiles (#NEW-1 / C-6)
-- ------------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS has_passcode BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS passcode_updated_at TIMESTAMPTZ NULL;

-- ------------------------------------------------------------------------------
-- 2. Facility-scoped deleted_items_log + trigger + RLS (AUD4-3)
-- ------------------------------------------------------------------------------
ALTER TABLE public.deleted_items_log
    ADD COLUMN IF NOT EXISTS facility_id uuid NULL;

CREATE INDEX IF NOT EXISTS idx_deleted_items_log_facility_deleted_at
    ON public.deleted_items_log (facility_id, deleted_at DESC);

UPDATE public.deleted_items_log
   SET facility_id = record_id::uuid
 WHERE table_name = 'facilities'
   AND facility_id IS NULL
   AND record_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

CREATE OR REPLACE FUNCTION public.log_deleted_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_facility_id uuid;
BEGIN
    v_facility_id := CASE
        WHEN TG_TABLE_NAME = 'facilities' THEN OLD.id
        ELSE NULLIF(pg_catalog.to_jsonb(OLD)->>'facility_id', '')::uuid
    END;

    INSERT INTO public.deleted_items_log (table_name, record_id, facility_id, deleted_at)
    VALUES (TG_TABLE_NAME, OLD.id::text, v_facility_id, pg_catalog.now());

    RETURN OLD;
END;
$function$;

DROP POLICY IF EXISTS "Allow authenticated read deleted_items_log" ON public.deleted_items_log;
CREATE POLICY "Allow authenticated read deleted_items_log"
ON public.deleted_items_log
FOR SELECT TO authenticated
USING (
    public.is_pharma_i()
    OR public.is_pharma_ii()
    OR (
        public.is_bhw()
        AND (
            (facility_id IS NULL AND table_name IN ('medicines', 'facilities'))
            OR facility_id = public.get_user_facility()
        )
    )
);

-- ------------------------------------------------------------------------------
-- 3. Remaining SECURITY DEFINER helpers pinned to SET search_path TO '' (AUD4-8)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_current_profile_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT auth.uid();
$function$;

CREATE OR REPLACE FUNCTION public.is_pharma_i()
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
           AND p.role = 'PHARMA_I'
           AND p.status = 'ACTIVE'
           AND f.status = 'ACTIVE'
           AND f.facility_type = 'CHO'
    );
$function$;

CREATE OR REPLACE FUNCTION public.is_pharma_ii()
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
           AND p.role = 'PHARMA_II'
           AND p.status = 'ACTIVE'
           AND f.status = 'ACTIVE'
           AND f.facility_type = 'CHO'
    );
$function$;

CREATE OR REPLACE FUNCTION public.is_same_facility(target_facility uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT target_facility = public.get_user_facility();
$function$;

CREATE OR REPLACE FUNCTION public.generate_patient_code()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    new.patient_code := 'PRD-' || pg_catalog.lpad(pg_catalog.nextval('public.patient_code_seq')::text, 4, '0');
    RETURN new;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_row_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    NEW.updated_at = pg_catalog.now();
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.log_own_password_change()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (auth.uid(), 'Password Changed', 'User Account', 'User changed their account password.');
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_own_profile_avatar(p_avatar_url text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
    IF (SELECT auth.uid()) IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    UPDATE public.profiles
       SET avatar_url = NULLIF(pg_catalog.btrim(COALESCE(p_avatar_url, '')), ''),
           updated_at = pg_catalog.now()
     WHERE id = (SELECT auth.uid())
       AND status = 'ACTIVE';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active profile not found';
    END IF;

    INSERT INTO public.activity_logs (user_id, action, module, details)
    VALUES (
        (SELECT auth.uid()),
        'Profile Photo Updated',
        'User Account',
        'User updated their profile photo.'
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_patient_archive_and_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_has_history boolean := false;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF new.archived_at IS DISTINCT FROM old.archived_at
           OR new.archived_by IS DISTINCT FROM old.archived_by
           OR COALESCE(new.archive_reason, '') IS DISTINCT FROM COALESCE(old.archive_reason, '')
        THEN
            IF NOT (public.is_pharma_i() OR public.is_pharma_ii()) THEN
                RAISE EXCEPTION 'Only CHO staff can archive or restore patient records.';
            END IF;

            IF old.archived_at IS NULL AND new.archived_at IS NOT NULL THEN
                new.archived_by := public.get_current_profile_id();
                new.archive_reason := NULLIF(pg_catalog.btrim(COALESCE(new.archive_reason, '')), '');
            ELSIF old.archived_at IS NOT NULL AND new.archived_at IS NULL THEN
                new.archived_by := NULL;
                new.archive_reason := NULL;
            ELSE
                new.archived_by := COALESCE(old.archived_by, public.get_current_profile_id());
                new.archive_reason := NULLIF(pg_catalog.btrim(COALESCE(new.archive_reason, '')), '');
            END IF;
        END IF;

        RETURN new;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF NOT public.is_pharma_ii() THEN
            RAISE EXCEPTION 'Only Pharmacist II can permanently delete patient records.';
        END IF;

        IF old.archived_at IS NULL THEN
            RAISE EXCEPTION 'Archive the patient before permanent deletion.';
        END IF;

        SELECT EXISTS (
            SELECT 1
              FROM public.medicine_dispensing md
             WHERE md.patient_id = old.id
        ) INTO v_has_history;

        IF v_has_history THEN
            RAISE EXCEPTION 'This patient has dispensing history and cannot be permanently deleted. Keep the archived record for audit history.';
        END IF;

        RETURN old;
    END IF;

    RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    full_name text;
    first_name_value text;
    last_name_value text;
BEGIN
    IF new.email IS NULL THEN
        RETURN new;
    END IF;

    full_name := NULLIF(
        pg_catalog.btrim(COALESCE(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')),
        ''
    );

    first_name_value := COALESCE(
        NULLIF(pg_catalog.split_part(full_name, ' ', 1), ''),
        'Google'
    );

    last_name_value := COALESCE(
        NULLIF(pg_catalog.btrim(pg_catalog.substr(full_name, pg_catalog.length(first_name_value) + 1)), ''),
        'User'
    );

    INSERT INTO public.profiles (
        id,
        first_name,
        last_name,
        email,
        role,
        status
    )
    VALUES (
        new.id,
        first_name_value,
        last_name_value,
        new.email,
        'BHW',
        'PENDING'
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN new;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prevent_last_active_pharma_ii_lockout()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_was_active_cho_pharma_ii boolean := false;
    v_will_remain_active_cho_pharma_ii boolean := false;
    v_other_active_cho_pharma_ii_count integer := 0;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        SELECT EXISTS (
            SELECT 1
              FROM public.facilities f
             WHERE f.id = old.facility_id
               AND old.role = 'PHARMA_II'
               AND old.status = 'ACTIVE'
               AND f.status = 'ACTIVE'
               AND f.facility_type = 'CHO'
        )
        INTO v_was_active_cho_pharma_ii;

        IF NOT v_was_active_cho_pharma_ii THEN
            RETURN new;
        END IF;

        SELECT EXISTS (
            SELECT 1
              FROM public.facilities f
             WHERE f.id = new.facility_id
               AND new.role = 'PHARMA_II'
               AND new.status = 'ACTIVE'
               AND f.status = 'ACTIVE'
               AND f.facility_type = 'CHO'
        )
        INTO v_will_remain_active_cho_pharma_ii;

        IF v_will_remain_active_cho_pharma_ii THEN
            RETURN new;
        END IF;
    ELSIF TG_OP = 'DELETE' THEN
        SELECT EXISTS (
            SELECT 1
              FROM public.facilities f
             WHERE f.id = old.facility_id
               AND old.role = 'PHARMA_II'
               AND old.status = 'ACTIVE'
               AND f.status = 'ACTIVE'
               AND f.facility_type = 'CHO'
        )
        INTO v_was_active_cho_pharma_ii;

        IF NOT v_was_active_cho_pharma_ii THEN
            RETURN old;
        END IF;
    END IF;

    SELECT pg_catalog.count(*)::integer
      INTO v_other_active_cho_pharma_ii_count
      FROM public.profiles p
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id <> old.id
       AND p.role = 'PHARMA_II'
       AND p.status = 'ACTIVE'
       AND f.status = 'ACTIVE'
       AND f.facility_type = 'CHO';

    IF v_other_active_cho_pharma_ii_count = 0 THEN
        RAISE EXCEPTION 'At least one active Pharmacist II assigned to CHO must remain.';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN old;
    END IF;

    RETURN new;
END;
$function$;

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
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH current_profile AS (
    SELECT id, role, facility_id, status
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
      cp.role AS current_role,
      cp.facility_id AS current_facility_id,
      pg_catalog.lower(COALESCE(n.title, '') || ' ' || COALESCE(n.message, '')) AS searchable_notification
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
    OR (
      current_role = 'PHARMA_I'
      AND recipient_facility_id IS NOT NULL
      AND (
        searchable_notification LIKE '%stock%'
        OR searchable_notification LIKE '%inventory%'
        OR searchable_notification LIKE '%request%'
        OR searchable_notification LIKE '%transfer%'
        OR searchable_notification LIKE '%dispens%'
        OR searchable_notification LIKE '%medicine%'
        OR searchable_notification LIKE '%expir%'
        OR searchable_notification LIKE '%facility%'
      )
    )
    OR (
      current_role = 'BHW'
      AND recipient_facility_id = current_facility_id
      AND recipient_facility_id IS NOT NULL
      AND (
        searchable_notification LIKE '%stock%'
        OR searchable_notification LIKE '%inventory%'
        OR searchable_notification LIKE '%request%'
        OR searchable_notification LIKE '%transfer%'
        OR searchable_notification LIKE '%dispens%'
        OR searchable_notification LIKE '%medicine%'
        OR searchable_notification LIKE '%expir%'
        OR searchable_notification LIKE '%facility%'
      )
    )
  ORDER BY created_at DESC;
$function$;

CREATE OR REPLACE FUNCTION public.sync_google_identity_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    remaining_google_email text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF old.provider = 'google' AND old.email IS NOT NULL THEN
            SELECT i.email
              INTO remaining_google_email
              FROM auth.identities i
             WHERE i.user_id = old.user_id
               AND i.provider = 'google'
               AND i.email IS NOT NULL
             ORDER BY i.created_at DESC
             LIMIT 1;

            UPDATE auth.users
               SET email = remaining_google_email,
                   email_confirmed_at = CASE
                       WHEN remaining_google_email IS NULL THEN NULL
                       ELSE COALESCE(email_confirmed_at, pg_catalog.now())
                   END,
                   updated_at = pg_catalog.now()
             WHERE id = old.user_id
               AND (email = old.email OR email IS NULL);

            UPDATE public.profiles
               SET email = remaining_google_email,
                   updated_at = pg_catalog.now()
             WHERE id = old.user_id
               AND (email = old.email OR email IS NULL);
        END IF;

        RETURN old;
    END IF;

    IF new.provider = 'google' AND new.email IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1
              FROM auth.users existing_user
             WHERE existing_user.email = new.email
               AND existing_user.id <> new.user_id
        ) THEN
            UPDATE auth.users
               SET email = new.email,
                   email_confirmed_at = COALESCE(email_confirmed_at, pg_catalog.now()),
                   updated_at = pg_catalog.now()
             WHERE id = new.user_id
               AND (email IS NULL OR email = new.email);
        END IF;

        IF NOT EXISTS (
            SELECT 1
              FROM public.profiles existing_profile
             WHERE existing_profile.email = new.email
               AND existing_profile.id <> new.user_id
        ) THEN
            UPDATE public.profiles
               SET email = new.email,
                   updated_at = pg_catalog.now()
             WHERE id = new.user_id
               AND (email IS NULL OR email = new.email);
        END IF;
    END IF;

    RETURN new;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_own_profile_contact(p_first_name text, p_last_name text, p_email text DEFAULT NULL::text, p_phone_number text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_profile public.profiles%ROWTYPE;
    v_auth_email text;
    v_auth_phone text;
    v_auth_phone_digits text;
    v_auth_phone_local text;
    v_next_first_name text := pg_catalog.btrim(p_first_name);
    v_next_last_name text := pg_catalog.btrim(p_last_name);
    v_next_email text := NULLIF(pg_catalog.btrim(COALESCE(p_email, '')), '');
    v_next_phone_number text := NULLIF(pg_catalog.btrim(COALESCE(p_phone_number, '')), '');
    v_next_phone_digits text;
    v_next_phone_local text;
    v_details text[] := ARRAY[]::text[];
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    IF NULLIF(v_next_first_name, '') IS NULL THEN
        RAISE EXCEPTION 'First name is required';
    END IF;

    IF NULLIF(v_next_last_name, '') IS NULL THEN
        RAISE EXCEPTION 'Last name is required';
    END IF;

    SELECT email, phone
      INTO v_auth_email, v_auth_phone
      FROM auth.users
     WHERE id = auth.uid();

    v_auth_phone_digits := pg_catalog.regexp_replace(COALESCE(v_auth_phone, ''), '[^0-9]', '', 'g');
    v_auth_phone_local := CASE
        WHEN v_auth_phone_digits ~ '^63[0-9]{10}$' THEN '0' || pg_catalog.substr(v_auth_phone_digits, 3)
        WHEN v_auth_phone_digits ~ '^09[0-9]{9}$' THEN v_auth_phone_digits
        ELSE NULL
    END;

    v_next_phone_digits := pg_catalog.regexp_replace(COALESCE(v_next_phone_number, ''), '[^0-9]', '', 'g');
    v_next_phone_local := CASE
        WHEN v_next_phone_digits = '' THEN NULL
        WHEN v_next_phone_digits ~ '^63[0-9]{10}$' THEN '0' || pg_catalog.substr(v_next_phone_digits, 3)
        WHEN v_next_phone_digits ~ '^09[0-9]{9}$' THEN v_next_phone_digits
        ELSE NULL
    END;

    IF v_next_phone_number IS NOT NULL AND v_next_phone_local IS NULL THEN
        RAISE EXCEPTION 'Phone number must use 09XXXXXXXXX format';
    END IF;

    SELECT *
      INTO v_profile
      FROM public.profiles
     WHERE id = auth.uid()
       AND status = 'ACTIVE'
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'An active profile is required to update contact details';
    END IF;

    IF v_profile.email IS DISTINCT FROM v_next_email THEN
        IF v_next_email IS NULL THEN
            IF v_auth_email IS NOT NULL THEN
                RAISE EXCEPTION 'Remove Gmail login through Supabase Auth before clearing the profile email';
            END IF;
        ELSIF pg_catalog.lower(v_next_email) IS DISTINCT FROM pg_catalog.lower(COALESCE(v_auth_email, '')) THEN
            RAISE EXCEPTION 'Email updates require a verified Supabase Auth email';
        END IF;

        v_details := pg_catalog.array_append(
            v_details,
            'Gmail changed from "' || COALESCE(v_profile.email, 'Not connected') || '" to "' || COALESCE(v_next_email, 'Not connected') || '"'
        );
    END IF;

    IF COALESCE(v_profile.phone_number, '') IS DISTINCT FROM COALESCE(v_next_phone_local, '') THEN
        IF v_next_phone_local IS NULL THEN
            IF v_auth_phone_local IS NOT NULL THEN
                RAISE EXCEPTION 'Remove phone login through Supabase Auth before clearing the profile phone number';
            END IF;
        ELSIF v_next_phone_local IS DISTINCT FROM v_auth_phone_local THEN
            RAISE EXCEPTION 'Phone updates require verified Supabase Auth phone login';
        END IF;

        v_details := pg_catalog.array_append(
            v_details,
            'Phone number changed from "' || COALESCE(v_profile.phone_number, 'Not connected') || '" to "' || COALESCE(v_next_phone_local, 'Not connected') || '"'
        );
    END IF;

    IF v_profile.first_name IS DISTINCT FROM v_next_first_name THEN
        v_details := pg_catalog.array_append(v_details, 'First name changed from "' || COALESCE(v_profile.first_name, '') || '" to "' || v_next_first_name || '"');
    END IF;

    IF v_profile.last_name IS DISTINCT FROM v_next_last_name THEN
        v_details := pg_catalog.array_append(v_details, 'Last name changed from "' || COALESCE(v_profile.last_name, '') || '" to "' || v_next_last_name || '"');
    END IF;

    UPDATE public.profiles
       SET first_name = v_next_first_name,
           last_name = v_next_last_name,
           email = v_next_email,
           phone_number = v_next_phone_local,
           updated_at = pg_catalog.now()
     WHERE id = auth.uid();

    IF COALESCE(pg_catalog.array_length(v_details, 1), 0) > 0 THEN
        INSERT INTO public.activity_logs (user_id, action, module, details)
        VALUES (auth.uid(), 'Profile Updated', 'User Account', pg_catalog.array_to_string(v_details, '; '));
    END IF;
END;
$function$;

-- ------------------------------------------------------------------------------
-- 4. AUD4-7: Require active CHO facility assignment in approve_and_release & reconcile
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_and_release_medicine_request(p_request_id uuid, p_allocations jsonb, p_remarks text DEFAULT NULL::text)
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

CREATE OR REPLACE FUNCTION public.reconcile_stock_deficit(p_audit_id uuid, p_action text, p_notes text DEFAULT NULL::text)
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
      JOIN public.facilities f ON f.id = p.facility_id
     WHERE p.id = auth.uid()
       AND p.status = 'ACTIVE'
       AND f.facility_type = 'CHO'
       AND f.status = 'ACTIVE';

    IF v_caller_id IS NULL OR v_caller_role NOT IN ('PHARMA_I', 'PHARMA_II') THEN
        RAISE EXCEPTION 'Only active CHO pharmacists can reconcile stock deficits.'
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

-- ------------------------------------------------------------------------------
-- 5. B-1 / 2A: Subtract PENDING CHO request_reserved in dispense_walk_in
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispense_walk_in(p_patient_id uuid, p_items jsonb, p_prescribed_by text, p_transaction_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_caller_id uuid;
    v_caller_facility uuid;
    v_caller_facility_type public.facility_type;
    v_caller_role public.user_role;
    v_patient public.patients%ROWTYPE;
    v_transaction_id uuid;
    v_item record;
    v_batch record;
    v_take integer;
    v_available integer;
    v_program_reserved integer;
    v_request_reserved integer;
    v_total_reserved integer;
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
    SELECT p.id, p.facility_id, f.facility_type, p.role
      INTO v_caller_id, v_caller_facility, v_caller_facility_type, v_caller_role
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

        v_request_reserved := 0;
        IF v_caller_facility_type = 'CHO' THEN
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
        END IF;

        v_total_reserved := v_program_reserved + v_request_reserved;

        IF v_total_reserved > 0 AND v_item.quantity > GREATEST(0, v_available - v_total_reserved) THEN
            RAISE EXCEPTION 'Requested quantity (%) exceeds unreserved stock (% units reserved for scheduled programs and pending barangay requests).',
                v_item.quantity, v_total_reserved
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

-- ------------------------------------------------------------------------------
-- 6. #NEW-5: Exclude reconciled deficits from void inventory restoration
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.void_dispensing_transaction(p_transaction_id uuid, p_reason text)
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
           AND sda.status IN ('PENDING_RECONCILIATION', 'RECONCILED')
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
       AND status IN ('PENDING_RECONCILIATION', 'RECONCILED');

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
-- 7. B-5: Serialize save_other_program & submit_bhw_medicine_request via locks
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_other_program(p_program_id uuid DEFAULT NULL::uuid, p_program_name text DEFAULT NULL::text, p_program_date date DEFAULT NULL::date, p_description text DEFAULT NULL::text, p_items jsonb DEFAULT '[]'::jsonb)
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

        PERFORM i.id
          FROM public.inventory i
         WHERE i.facility_id = v_program.facility_id
           AND i.medicine_id = v_item.medicine_id
         ORDER BY i.expiration_date, i.date_received, i.id
         FOR UPDATE;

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

CREATE OR REPLACE FUNCTION public.submit_bhw_medicine_request(p_items jsonb, p_remarks text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_available_quantity bigint;
    v_facility_id uuid;
    v_item record;
    v_lock record;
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

-- ------------------------------------------------------------------------------
-- 8. A-7: Idempotent offline RPC wrappers for confirm & reject medicine requests
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_request_received_idempotent(
    p_operation_id uuid,
    request_id uuid
)
 RETURNS TABLE(
     id uuid,
     status public.request_status,
     received_by uuid,
     received_at timestamp with time zone
 )
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
    v_existing_request_id uuid;
BEGIN
    v_existing_request_id := private.claim_offline_operation(p_operation_id, 'CONFIRM_REQUEST_RECEIVED');
    IF v_existing_request_id IS NOT NULL THEN
        RETURN QUERY
        SELECT r.id, r.status, r.received_by, r.received_at
          FROM public.medicine_requests r
         WHERE r.id = v_existing_request_id;
        RETURN;
    END IF;

    RETURN QUERY
    SELECT * FROM public.confirm_request_received(request_id);

    UPDATE private.offline_operation_receipts
       SET result_id = request_id
     WHERE user_id = auth.uid()
       AND operation_id = p_operation_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reject_medicine_request_idempotent(
    p_operation_id uuid,
    p_request_id uuid,
    p_remarks text DEFAULT NULL::text
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_result_id uuid;
BEGIN
    v_result_id := private.claim_offline_operation(p_operation_id, 'REJECT_MEDICINE_REQUEST');
    IF v_result_id IS NOT NULL THEN
        RETURN v_result_id;
    END IF;

    v_result_id := public.reject_medicine_request(p_request_id, p_remarks);

    UPDATE private.offline_operation_receipts
       SET result_id = v_result_id
     WHERE user_id = auth.uid()
       AND operation_id = p_operation_id;

    RETURN v_result_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_request_received_idempotent(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_request_received_idempotent(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.reject_medicine_request_idempotent(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_medicine_request_idempotent(uuid, uuid, text) TO authenticated;
