-- The copies of the repository of a project on GitHub and on GitLab. docs/contracts/stored-data.md says what each column is.

CREATE TABLE copies (
  project TEXT NOT NULL REFERENCES projects (id),
  host TEXT NOT NULL CHECK (host IN ('github', 'gitlab')),
  -- The name of the repository on the host.
  repository TEXT NOT NULL,
  public_key TEXT NOT NULL,
  -- Each change of the branches adds 1. NULL: nobody pressed Copy now yet.
  change BIGINT,
  -- `change` before the last push. A higher `change` has no push yet.
  tried BIGINT NOT NULL DEFAULT 0,
  copied_at TIMESTAMPTZ,
  -- Of the last push, when it failed.
  failed_at TIMESTAMPTZ,
  error TEXT,
  made_by TEXT NOT NULL REFERENCES people (id),
  made_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project, host),
  CHECK ((failed_at IS NULL) = (error IS NULL))
);
-- One project copies to a repository. The two hosts read `A` and `a` as the same.
CREATE UNIQUE INDEX copies_repository ON copies (host, LOWER(repository));
