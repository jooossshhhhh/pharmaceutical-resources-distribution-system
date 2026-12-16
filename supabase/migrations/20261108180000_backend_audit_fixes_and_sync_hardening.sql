-- ==============================================================================
-- Migration: 20261108180000_backend_audit_fixes_and_sync_hardening.sql
-- Purpose:
--   1. Add updated_at columns and auto-refresh triggers to medicines and
--      medicine_dispensing so delta-sync watermarks succeed without Error 42703.
--   2. Add deletion tombstone triggers for patients, medicine_requests,
--      and stock_returns so cloud deletions propagate to offline desktop replicas.
--   3. Add missing indexes for delta sync watermarking and transaction grouping.
-- ==============================================================================

-- 1. ADD updated_at TO medicines AND medicine_dispensing
ALTER TABLE public.medicines
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

ALTER TABLE public.medicine_dispensing
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- Backfill existing rows if any are NULL
UPDATE public.medicines
SET updated_at = now()
WHERE updated_at IS NULL;

UPDATE public.medicine_dispensing
SET updated_at = COALESCE(dispense_date, now())
WHERE updated_at IS NULL;

-- 2. CREATE AUTO-REFRESH TRIGGER FUNCTION FOR updated_at
CREATE OR REPLACE FUNCTION public.handle_row_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_medicines_updated_at ON public.medicines;
CREATE TRIGGER trg_medicines_updated_at
BEFORE UPDATE ON public.medicines
FOR EACH ROW EXECUTE FUNCTION public.handle_row_updated_at();

DROP TRIGGER IF EXISTS trg_medicine_dispensing_updated_at ON public.medicine_dispensing;
CREATE TRIGGER trg_medicine_dispensing_updated_at
BEFORE UPDATE ON public.medicine_dispensing
FOR EACH ROW EXECUTE FUNCTION public.handle_row_updated_at();

-- 3. INDEXES FOR DELTA SYNC AND DISPENSING TRANSACTIONS
CREATE INDEX IF NOT EXISTS idx_medicines_updated_at
  ON public.medicines(updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_updated_at
  ON public.medicine_dispensing(updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_tx_id
  ON public.medicine_dispensing(dispensing_transaction_id);

CREATE INDEX IF NOT EXISTS idx_medicine_dispensing_patient_date
  ON public.medicine_dispensing(patient_id, dispense_date DESC);

-- 4. ENSURE sync_tombstones TABLE & LOGGING FUNCTION EXIST
CREATE TABLE IF NOT EXISTS public.sync_tombstones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    table_name TEXT NOT NULL,
    record_id TEXT NOT NULL,
    deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sync_tombstones_delta 
ON public.sync_tombstones (table_name, deleted_at DESC);

ALTER TABLE public.sync_tombstones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated read sync_tombstones" ON public.sync_tombstones;
CREATE POLICY "Allow authenticated read sync_tombstones"
ON public.sync_tombstones
FOR SELECT TO authenticated
USING (true);

CREATE OR REPLACE FUNCTION public.log_sync_tombstone()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    INSERT INTO public.sync_tombstones (table_name, record_id, deleted_at)
    VALUES (TG_TABLE_NAME, OLD.id::text, now());
    RETURN OLD;
END;
$$;

-- 5. ATTACH DELETION TOMBSTONE TRIGGERS TO PREVENT ORPHANED LOCAL RECORDS
DROP TRIGGER IF EXISTS trg_patients_tombstone ON public.patients;
CREATE TRIGGER trg_patients_tombstone
AFTER DELETE ON public.patients
FOR EACH ROW EXECUTE FUNCTION public.log_sync_tombstone();

DROP TRIGGER IF EXISTS trg_requests_tombstone ON public.medicine_requests;
CREATE TRIGGER trg_requests_tombstone
AFTER DELETE ON public.medicine_requests
FOR EACH ROW EXECUTE FUNCTION public.log_sync_tombstone();

DROP TRIGGER IF EXISTS trg_stock_returns_tombstone ON public.stock_returns;
CREATE TRIGGER trg_stock_returns_tombstone
AFTER DELETE ON public.stock_returns
FOR EACH ROW EXECUTE FUNCTION public.log_sync_tombstone();

DROP TRIGGER IF EXISTS trg_fmt_tombstone ON public.facility_medicine_thresholds;
CREATE TRIGGER trg_fmt_tombstone
AFTER DELETE ON public.facility_medicine_thresholds
FOR EACH ROW EXECUTE FUNCTION public.log_sync_tombstone();
