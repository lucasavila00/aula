-- A project has an id that never changes and one or more addresses.
CREATE TABLE projects (
  -- A UUID.
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  -- NULL for a project that is not archived.
  archived_by TEXT,
  archived_at TEXT
);

CREATE TABLE project_addresses (
  -- The primary key: an address opens one project only.
  address TEXT PRIMARY KEY NOT NULL,
  project TEXT NOT NULL REFERENCES projects (id),
  main INTEGER NOT NULL CHECK (main IN (0, 1))
);
-- A project has one main address.
CREATE UNIQUE INDEX project_addresses_main ON project_addresses (project) WHERE main = 1;

DROP TABLE repository_names;
DROP TABLE archived_repositories;

ALTER TABLE builds RENAME COLUMN repository TO project;
ALTER TABLE drafts RENAME COLUMN repository TO project;
ALTER TABLE git_tokens RENAME COLUMN repository TO project;
DROP INDEX builds_repository_created_at;
CREATE INDEX builds_project_created_at ON builds (project, created_at);
