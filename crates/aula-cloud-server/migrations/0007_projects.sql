-- A project has an id that never changes and one or more addresses. A project of before keeps its text as
-- its id, and has the same text as its address.

CREATE TABLE projects (
  -- A UUID for each new project.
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

-- A project that is in no table has no name, no push and no token that works: its repository is empty. The
-- tool remote makes the project again.
INSERT INTO projects (id, name, archived_by, archived_at)
SELECT known.id, COALESCE(NULLIF(names.name, ''), known.id), archived.archived_by, archived.archived_at
FROM (
  SELECT repository AS id FROM builds
  UNION SELECT repository FROM drafts
  UNION SELECT repository FROM git_tokens
  UNION SELECT repository FROM repository_names
  UNION SELECT repository FROM archived_repositories
) AS known
LEFT JOIN repository_names AS names ON names.repository = known.id
LEFT JOIN archived_repositories AS archived ON archived.repository = known.id;
INSERT INTO project_addresses (address, project, main) SELECT id, id, 1 FROM projects;

DROP TABLE repository_names;
DROP TABLE archived_repositories;

ALTER TABLE builds RENAME COLUMN repository TO project;
ALTER TABLE drafts RENAME COLUMN repository TO project;
ALTER TABLE git_tokens RENAME COLUMN repository TO project;
DROP INDEX builds_repository_created_at;
CREATE INDEX builds_project_created_at ON builds (project, created_at);
