-- A commit is the revision of one draft of its project: docs/adr/56-a-commit-has-one-draft-or-one-version.md.

-- The second revision of a commit goes away. The draft of the build keeps the commit, or else the first draft that had it.
CREATE TEMPORARY TABLE lost ON COMMIT DROP AS
SELECT * FROM (
  SELECT project, branch, number, "commit", FIRST_VALUE(branch) OVER (
    PARTITION BY project, "commit"
    ORDER BY EXISTS (
      SELECT FROM builds JOIN tasks ON tasks.id = task
      WHERE tasks.project = revisions.project AND builds."commit" = revisions."commit" AND builds.branch = revisions.branch
    ) DESC, pushed_at, branch
  ) AS keeper
  FROM revisions
) AS all_revisions
WHERE branch <> keeper;
DELETE FROM revisions USING lost
WHERE revisions.project = lost.project AND revisions.branch = lost.branch AND revisions.number = lost.number;

-- A draft with no other revision goes away. What people wrote in it goes to the draft that keeps the commit.
CREATE TEMPORARY TABLE lost_drafts ON COMMIT DROP AS
SELECT DISTINCT ON (project, branch) project, branch, keeper FROM lost
WHERE NOT EXISTS (SELECT FROM revisions WHERE revisions.project = lost.project AND revisions.branch = lost.branch)
ORDER BY project, branch, number DESC;
UPDATE draft_comments SET branch = keeper FROM lost_drafts AS lost
WHERE draft_comments.project = lost.project AND draft_comments.branch = lost.branch;
INSERT INTO fixes (project, branch, issue)
SELECT project, keeper, issue FROM fixes JOIN lost_drafts USING (project, branch)
ON CONFLICT DO NOTHING;
DELETE FROM fixes USING lost_drafts AS lost WHERE fixes.project = lost.project AND fixes.branch = lost.branch;
DELETE FROM drafts USING lost_drafts AS lost WHERE drafts.project = lost.project AND drafts.branch = lost.branch;

-- In a draft that stays, a comment and an answer at the lost revision go to the nearest one, the older one first.
CREATE TEMPORARY TABLE nearest ON COMMIT DROP AS
SELECT DISTINCT ON (lost.project, lost.branch, lost.number) lost.project, lost.branch, lost."commit" AS was, near."commit"
FROM lost JOIN revisions AS near ON near.project = lost.project AND near.branch = lost.branch
ORDER BY lost.project, lost.branch, lost.number, abs(near.number - lost.number), near.number;
UPDATE draft_comment_messages AS messages SET "commit" = nearest."commit"
FROM nearest JOIN draft_comments AS comments ON comments.project = nearest.project AND comments.branch = nearest.branch
WHERE messages.comment = comments.id AND messages."commit" = was;
UPDATE draft_comments AS comments SET "commit" = nearest."commit" FROM nearest
WHERE comments.project = nearest.project AND comments.branch = nearest.branch AND comments."commit" = was;

-- The numbers of a draft have no gap.
ALTER TABLE revisions DROP CONSTRAINT revisions_pkey;
UPDATE revisions SET number = new.number
FROM (
  SELECT project, branch, "commit", ROW_NUMBER() OVER (PARTITION BY project, branch ORDER BY number) AS number FROM revisions
) AS new
WHERE revisions.project = new.project AND revisions.branch = new.branch AND revisions."commit" = new."commit"
  AND revisions.number <> new.number;
ALTER TABLE revisions ADD PRIMARY KEY (project, branch, number);

ALTER TABLE revisions DROP CONSTRAINT revisions_project_branch_commit_key;
ALTER TABLE revisions ADD UNIQUE (project, "commit");
