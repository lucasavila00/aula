-- The number of the warnings of the check. The texts are in the result file of the build.
ALTER TABLE builds ADD COLUMN warnings INTEGER NOT NULL DEFAULT 0;
