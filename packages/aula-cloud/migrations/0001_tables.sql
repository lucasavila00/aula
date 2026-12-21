CREATE TABLE pipelines (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  repository TEXT NOT NULL,
  branch TEXT NOT NULL,
  "commit" TEXT NOT NULL,
  n INTEGER NOT NULL,
  state TEXT NOT NULL,
  site TEXT,
  error TEXT,
  pushed_by TEXT,
  created_at TEXT NOT NULL,
  queued_at TEXT,
  ended_at TEXT,
  copied_from TEXT
);
CREATE UNIQUE INDEX pipelines_input_n ON pipelines (kind, repository, "commit", n);
CREATE INDEX pipelines_repository_created_at ON pipelines (repository, created_at);
CREATE INDEX pipelines_pushed_by_queued_at ON pipelines (pushed_by, queued_at);
CREATE INDEX pipelines_site ON pipelines (site);

-- One row for each step of the plan of a pipeline (PLANS of pipeline-types.ts).
CREATE TABLE pipeline_steps (
  pipeline TEXT NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  step TEXT NOT NULL,
  state TEXT NOT NULL,
  started_at TEXT,
  ended_at TEXT,
  error TEXT,
  copied_from TEXT,
  PRIMARY KEY (pipeline, step),
  UNIQUE (pipeline, position)
);
CREATE UNIQUE INDEX pipeline_steps_running ON pipeline_steps (pipeline) WHERE state = 'running';

CREATE TABLE archived_repositories (
  repository TEXT PRIMARY KEY,
  archived_by TEXT NOT NULL,
  archived_at TEXT NOT NULL
);

CREATE TABLE repository_names (
  repository TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL
);

CREATE TABLE drafts (
  repository TEXT NOT NULL,
  branch TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (repository, branch)
);

CREATE TABLE preferences (
  "user" TEXT PRIMARY KEY,
  code_mode INTEGER NOT NULL
);

-- The starts of the hourly limits.
CREATE TABLE starts (
  kind TEXT NOT NULL,
  person TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX starts_kind_person_at ON starts (kind, person, at);
