-- Add connectivity_mode column to facilities table
ALTER TABLE public.facilities
ADD COLUMN IF NOT EXISTS connectivity_mode text DEFAULT 'ONLINE_SYSTEM';

COMMENT ON COLUMN public.facilities.connectivity_mode IS 'Operational connectivity mode: ONLINE_SYSTEM (PC & internet with PRDS access) or PAPER_BASED (offline with physical logbooks and paper RIS)';

