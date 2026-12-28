-- Each push to a draft gets a row: the newest row of `revisions` has the head of a draft, in place of `drafts`.

-- One row for each push to a draft. A row never changes.
CREATE TABLE revisions (
  project TEXT NOT NULL,
  branch TEXT NOT NULL,
  -- 1 is the first.
  number BIGINT NOT NULL,
  -- The newest commit of the push.
  "commit" TEXT NOT NULL,
  -- The first line of the message of the commit.
  subject TEXT NOT NULL,
  -- The person who pushed it. NULL: the push lost its row, and nobody had the email of the commit.
  pushed_by TEXT REFERENCES people (id),
  -- The time of the push, or of the commit when the push lost its row.
  pushed_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (project, branch, number),
  UNIQUE (project, branch, "commit"),
  FOREIGN KEY (project, branch) REFERENCES drafts (project, branch)
);

-- The newest revision of each draft. Its commit is the head of the draft.
CREATE VIEW newest_revisions AS
  SELECT DISTINCT ON (project, branch) * FROM revisions ORDER BY project, branch, number DESC;

-- Each commit of a draft with a build was a push, by the person and at the time of the first run of the build. The head is the
-- last push. A head with no build has no subject here: it gets the name of its draft.
WITH pushes AS (
  SELECT drafts.project, drafts.branch, FALSE AS is_head, builds."commit", subject, asked_by AS pushed_by,
    created_at AS pushed_at
  FROM builds JOIN tasks ON tasks.id = task
    JOIN drafts ON drafts.project = tasks.project AND drafts.branch = builds.branch
    JOIN runs ON runs.id = (SELECT MIN(id) FROM runs WHERE runs.task = builds.task)
  WHERE builds."commit" <> head
  UNION ALL
  SELECT project, branch, TRUE, head,
    COALESCE(
      (SELECT subject FROM builds JOIN tasks ON tasks.id = task
       WHERE tasks.project = drafts.project AND builds."commit" = head),
      name),
    pushed_by, pushed_at
  FROM drafts
)
INSERT INTO revisions (project, branch, number, "commit", subject, pushed_by, pushed_at)
SELECT project, branch, ROW_NUMBER() OVER (PARTITION BY project, branch ORDER BY is_head, pushed_at),
  "commit", subject, pushed_by, pushed_at
FROM pushes;

ALTER TABLE drafts DROP COLUMN head, DROP COLUMN pushed_by, DROP COLUMN pushed_at;
