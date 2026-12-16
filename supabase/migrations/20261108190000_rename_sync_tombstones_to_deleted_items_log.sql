-- Migration: Rename sync_tombstones to deleted_items_log
-- Date: 2026-11-08
-- Purpose: Standardize database naming conventions by replacing developer jargon 'sync_tombstones'
-- with clean business-domain terminology: 'deleted_items_log' (Deleted Items Log).

-- 1. Rename table and index
ALTER TABLE IF EXISTS public.sync_tombstones RENAME TO deleted_items_log;
ALTER INDEX IF EXISTS idx_sync_tombstones_delta RENAME TO idx_deleted_items_log_delta;

-- 2. Rename RLS policy
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'deleted_items_log' AND policyname = 'Allow authenticated read sync_tombstones'
    ) THEN
        ALTER POLICY "Allow authenticated read sync_tombstones" 
        ON public.deleted_items_log 
        RENAME TO "Allow authenticated read deleted_items_log";
    END IF;
END $$;

-- 3. Trigger Function for logging deleted records
CREATE OR REPLACE FUNCTION public.log_deleted_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.deleted_items_log (table_name, record_id, deleted_at)
    VALUES (TG_TABLE_NAME, OLD.id::text, now());
    RETURN OLD;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.log_deleted_item() FROM anon, authenticated, public;
GRANT EXECUTE ON FUNCTION public.log_deleted_item() TO postgres, service_role;

-- 4. Attach triggers using clean domain naming
CREATE OR REPLACE TRIGGER trg_inventory_deleted_item
AFTER DELETE ON public.inventory
FOR EACH ROW EXECUTE FUNCTION public.log_deleted_item();

CREATE OR REPLACE TRIGGER trg_medicines_deleted_item
AFTER DELETE ON public.medicines
FOR EACH ROW EXECUTE FUNCTION public.log_deleted_item();

CREATE OR REPLACE TRIGGER trg_facilities_deleted_item
AFTER DELETE ON public.facilities
FOR EACH ROW EXECUTE FUNCTION public.log_deleted_item();

CREATE OR REPLACE TRIGGER trg_other_programs_deleted_item
AFTER DELETE ON public.other_programs
FOR EACH ROW EXECUTE FUNCTION public.log_deleted_item();

CREATE OR REPLACE TRIGGER trg_patients_deleted_item
AFTER DELETE ON public.patients
FOR EACH ROW EXECUTE FUNCTION public.log_deleted_item();

CREATE OR REPLACE TRIGGER trg_requests_deleted_item
AFTER DELETE ON public.medicine_requests
FOR EACH ROW EXECUTE FUNCTION public.log_deleted_item();

CREATE OR REPLACE TRIGGER trg_stock_returns_deleted_item
AFTER DELETE ON public.stock_returns
FOR EACH ROW EXECUTE FUNCTION public.log_deleted_item();

CREATE OR REPLACE TRIGGER trg_fmt_deleted_item
AFTER DELETE ON public.facility_medicine_thresholds
FOR EACH ROW EXECUTE FUNCTION public.log_deleted_item();

-- 5. Drop redundant legacy views and tombstone functions
DROP VIEW IF EXISTS public.legacy_deleted_items_view CASCADE;
DROP VIEW IF EXISTS public.sync_tombstones CASCADE;
DROP FUNCTION IF EXISTS public.log_sync_tombstone() CASCADE;

