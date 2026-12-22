-- One row for each build of a commit (records.ts).
CREATE TABLE builds (
  id TEXT PRIMARY KEY,
  repository TEXT NOT NULL,
  branch TEXT NOT NULL,
  "commit" TEXT NOT NULL,
  n INTEGER NOT NULL,
  state TEXT NOT NULL,
  step TEXT,
  site TEXT,
  error TEXT,
  pushed_by TEXT,
  created_at TEXT NOT NULL,
  queued_at TEXT,
  ended_at TEXT
);
CREATE UNIQUE INDEX builds_commit_n ON builds (repository, "commit", n);
CREATE INDEX builds_repository_created_at ON builds (repository, created_at);
CREATE INDEX builds_pushed_by_queued_at ON builds (pushed_by, queued_at);
CREATE INDEX builds_site ON builds (site);
