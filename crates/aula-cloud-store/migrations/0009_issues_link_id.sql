-- An issue has the `linkId` of its video, not the id: only the `linkId` says which video it is in two builds.

ALTER TABLE issues RENAME COLUMN video TO link_id;

-- The issues that have the id of the video in `link_id` until a server starts. It reads the `linkId` in the build that the
-- person watched, which this file cannot do, and empties the table: `../src/issue_link_ids.rs`.
CREATE TABLE issues_with_id (
  issue TEXT PRIMARY KEY REFERENCES issues (id)
);
INSERT INTO issues_with_id SELECT id FROM issues;
