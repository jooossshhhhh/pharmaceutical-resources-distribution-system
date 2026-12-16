-- Add updated_at columns, auto-update triggers, and delta-sync indexes to
-- facilities, medicine_requests, and forecasting so syncManager delta watermark
-- queries succeed cleanly without Postgres 42703 fallback errors.

ALTER TABLE public.facilities
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.medicine_requests
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.medicine_requests
SET updated_at = COALESCE(received_at, approved_at, request_date, now());

ALTER TABLE public.forecasting
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.set_updated_at_timestamp()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_facilities_set_updated_at ON public.facilities;
CREATE TRIGGER trg_facilities_set_updated_at
  BEFORE UPDATE ON public.facilities
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at_timestamp();

DROP TRIGGER IF EXISTS trg_medicine_requests_set_updated_at ON public.medicine_requests;
CREATE TRIGGER trg_medicine_requests_set_updated_at
  BEFORE UPDATE ON public.medicine_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at_timestamp();

DROP TRIGGER IF EXISTS trg_forecasting_set_updated_at ON public.forecasting;
CREATE TRIGGER trg_forecasting_set_updated_at
  BEFORE UPDATE ON public.forecasting
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at_timestamp();

CREATE INDEX IF NOT EXISTS idx_facilities_updated_at ON public.facilities (updated_at);
CREATE INDEX IF NOT EXISTS idx_medicine_requests_updated_at ON public.medicine_requests (updated_at);
CREATE INDEX IF NOT EXISTS idx_forecasting_updated_at ON public.forecasting (updated_at);

