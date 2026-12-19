-- The records of the builds and of the publishes of aula-cloud: what the lists and the top bar of
-- a video page need. The build JSON in R2 holds the videos and the errors.
CREATE TABLE builds (
  id TEXT PRIMARY KEY,
  repository TEXT NOT NULL,
  branch TEXT NOT NULL,
  "commit" TEXT NOT NULL,
  site TEXT,
  state TEXT NOT NULL,
  step TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT
);

CREATE INDEX builds_repository_started_at ON builds (repository, started_at);
CREATE INDEX builds_started_at ON builds (started_at);
CREATE INDEX builds_site ON builds (site);

CREATE TABLE deployments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repository TEXT NOT NULL,
  "commit" TEXT NOT NULL,
  build TEXT NOT NULL,
  "user" TEXT NOT NULL,
  via TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE INDEX deployments_repository_at ON deployments (repository, at);
CREATE INDEX deployments_at ON deployments (at);
CREATE INDEX deployments_build ON deployments (build);
