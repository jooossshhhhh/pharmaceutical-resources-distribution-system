-- Add covering btree indexes for unindexed foreign keys on stock_deficit_audits
-- so relational lookups and DELETE/UPDATE checks on parent tables avoid sequential scans.

CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_dispensed_by
  ON public.stock_deficit_audits (dispensed_by);

CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_dispensing_id
  ON public.stock_deficit_audits (dispensing_id);

CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_inventory_batch_id
  ON public.stock_deficit_audits (inventory_batch_id)
  WHERE inventory_batch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_medicine_id
  ON public.stock_deficit_audits (medicine_id);

CREATE INDEX IF NOT EXISTS idx_stock_deficit_audits_reconciled_by
  ON public.stock_deficit_audits (reconciled_by)
  WHERE reconciled_by IS NOT NULL;

