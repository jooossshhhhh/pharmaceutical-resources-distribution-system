-- 1. Guard against duplicate daily stock/expiry alert inserts (protects against
--    UTC-vs-PHT timezone mismatches from any client version).
CREATE OR REPLACE FUNCTION public.prevent_duplicate_daily_stock_notifications()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  target_day date;
BEGIN
  IF NEW.title IN (
    'Low Stock Alert',
    'Critical Stock Alert',
    'Critical Low Stock Alert',
    'Expired Medicine Batch Alert',
    'Expiring Medicine Batch Alert'
  ) THEN
    target_day := (COALESCE(NEW.created_at, now()) AT TIME ZONE 'Asia/Manila')::date;

    IF EXISTS (
      SELECT 1
      FROM public.notifications existing
      WHERE existing.user_id = NEW.user_id
        AND existing.title = NEW.title
        AND existing.message = NEW.message
        AND (existing.created_at AT TIME ZONE 'Asia/Manila')::date = target_day
    ) THEN
      RETURN NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_duplicate_daily_stock_notifications ON public.notifications;
CREATE TRIGGER trg_prevent_duplicate_daily_stock_notifications
  BEFORE INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_duplicate_daily_stock_notifications();

-- 2. Purge existing duplicate daily stock/expiry notifications, keeping the
--    single most recent row per (user_id, title, message, Asia/Manila date).
WITH ranked AS (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY
        user_id,
        title,
        message,
        (created_at AT TIME ZONE 'Asia/Manila')::date
      ORDER BY created_at DESC, id DESC
    ) AS rn
  FROM public.notifications
  WHERE title IN (
    'Low Stock Alert',
    'Critical Stock Alert',
    'Critical Low Stock Alert',
    'Expired Medicine Batch Alert',
    'Expiring Medicine Batch Alert'
  )
)
DELETE FROM public.notifications n
USING ranked r
WHERE n.id = r.id
  AND r.rn > 1;

