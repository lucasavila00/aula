-- docs/contracts/stored-data.md says what each column means.

CREATE TABLE builds (
  id TEXT PRIMARY KEY NOT NULL,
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

CREATE TABLE archived_repositories (
  repository TEXT PRIMARY KEY NOT NULL,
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
  "user" TEXT PRIMARY KEY NOT NULL,
  code_mode INTEGER NOT NULL
);

-- The starts of the hourly limits.
CREATE TABLE starts (
  kind TEXT NOT NULL,
  person TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX starts_kind_person_at ON starts (kind, person, at);

-- The sessions of the web app.
CREATE TABLE sessions (
  -- The SHA-256 of the cookie, in hexadecimal: who reads this table cannot sign in with it.
  id TEXT PRIMARY KEY NOT NULL,
  -- The email of the person, or the subject of the issuer when it gives no email.
  "user" TEXT NOT NULL,
  email TEXT,
  -- The end of the access token of the issuer, in seconds since 1970-01-01 UTC.
  expires_at INTEGER NOT NULL
);
