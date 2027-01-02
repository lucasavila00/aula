-- The size of a downloaded file in the activity is the number that a person reads, in MB, not the bytes. It is the rule of `megabytes`
-- of aula-diagnostic: rounded up, with one decimal below 10.

UPDATE activity
SET action = action - 'size' || jsonb_build_object('megabytes',
  CASE WHEN CEIL((action->>'size')::NUMERIC / 100000) < 100
    THEN CEIL((action->>'size')::NUMERIC / 100000) / 10
    ELSE CEIL((action->>'size')::NUMERIC / 1000000)
  END)
WHERE action->>'kind' = 'fileDownloaded';
