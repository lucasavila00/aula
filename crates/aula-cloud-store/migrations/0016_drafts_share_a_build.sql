-- More than one draft can have a commit, and a commit has one build: the table `revisions` says which drafts have it.

DROP VIEW build_names;
ALTER TABLE builds DROP COLUMN branch;
CREATE INDEX revisions_commit ON revisions (project, "commit");

-- What a build is, for a person: its name and its draft. The name is `v12` when the commit is that of a version. Else it is
-- the name of the draft that pushed the commit first.
CREATE VIEW build_names AS
  SELECT builds.task AS build, COALESCE('v' || versions.number, drafts.name) AS name, drafts.branch
  FROM builds JOIN tasks ON tasks.id = builds.task
    LEFT JOIN versions ON versions.project = tasks.project AND versions.source = builds."commit"
    JOIN drafts ON drafts.project = tasks.project AND drafts.branch = COALESCE(versions.draft,
      (SELECT revisions.branch FROM revisions
       WHERE revisions.project = tasks.project AND revisions."commit" = builds."commit"
       ORDER BY pushed_at, revisions.branch LIMIT 1));
