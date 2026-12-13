ALTER TABLE positions
  ADD COLUMN created_at DATETIME(3) DEFAULT NULL AFTER opened_at_label;

-- Recover precise UTC creation times for legacy IDs that contain epoch milliseconds.
UPDATE positions
SET created_at = TIMESTAMPADD(
  MICROSECOND,
  CAST(SUBSTRING_INDEX(id, '-', 1) AS UNSIGNED) * 1000,
  '1970-01-01 00:00:00.000'
)
WHERE id REGEXP '^[0-9]{13}-';
