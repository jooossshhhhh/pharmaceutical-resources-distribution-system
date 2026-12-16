-- Migration: Drop profile_facility_change_requests
-- Date: 2026-11-09
-- Purpose: Remove redundant facility change request table, triggers, and functions.
-- Station assignment is handled directly by Pharmacist II in the User Management module.

DROP TABLE IF EXISTS public.profile_facility_change_requests CASCADE;
DROP FUNCTION IF EXISTS public.notify_and_log_facility_change_request() CASCADE;
DROP FUNCTION IF EXISTS public.review_profile_facility_change_request(uuid, public.facility_change_request_status) CASCADE;
DROP FUNCTION IF EXISTS public.review_profile_facility_change_request(uuid, facility_change_request_status) CASCADE;
DROP TYPE IF EXISTS public.facility_change_request_status CASCADE;

