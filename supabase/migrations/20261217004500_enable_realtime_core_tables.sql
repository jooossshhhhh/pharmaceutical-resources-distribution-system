-- Enable Supabase Realtime broadcasts on all core PRDS operational tables
-- so multi-workstation CRUD updates propagate automatically via the single
-- shared client Realtime hub without requiring manual Ctrl+R reloads.

DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'medicines',
    'facilities',
    'facility_medicine_thresholds',
    'medicine_dispensing',
    'stock_returns',
    'other_programs',
    'patients',
    'profiles',
    'activity_logs',
    'forecasting'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) AND NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;

