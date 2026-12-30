-- A comment on a draft has its sentence and the revision that the person watched, as an issue has. Its tables have the name that
-- people read.

ALTER TABLE draft_threads RENAME TO draft_comments;
ALTER TABLE draft_comments RENAME CONSTRAINT draft_threads_pkey TO draft_comments_pkey;
ALTER TABLE draft_comments RENAME CONSTRAINT draft_threads_project_branch_fkey TO draft_comments_project_branch_fkey;
ALTER INDEX draft_threads_draft RENAME TO draft_comments_draft;

ALTER TABLE draft_messages RENAME TO draft_comment_messages;
ALTER TABLE draft_comment_messages RENAME COLUMN thread TO comment;
ALTER TABLE draft_comment_messages RENAME CONSTRAINT draft_messages_pkey TO draft_comment_messages_pkey;
ALTER TABLE draft_comment_messages RENAME CONSTRAINT draft_messages_thread_fkey TO draft_comment_messages_comment_fkey;
ALTER INDEX draft_messages_thread RENAME TO draft_comment_messages_comment;

ALTER TABLE draft_comments
  -- The commit of the revision that the person watched.
  ADD COLUMN "commit" TEXT,
  -- The sentence of the comment in that revision, with the same columns as an issue. NULL: the comment is on the whole draft.
  ADD COLUMN link_id TEXT,
  ADD COLUMN chapter TEXT,
  ADD COLUMN number BIGINT,
  ADD COLUMN paragraph TEXT,
  ADD CHECK (num_nulls(link_id, chapter, number, paragraph) IN (0, 4));

-- A comment from before has the place of its sentence in its text. Its commit is the newest one of the time of the comment.
UPDATE draft_comments SET "commit" =
  (SELECT "commit" FROM draft_comment_messages WHERE comment = draft_comments.id ORDER BY id LIMIT 1);
ALTER TABLE draft_comments ALTER COLUMN "commit" SET NOT NULL;

UPDATE activity SET action = action - 'thread' || jsonb_build_object(
  'kind', replace(action ->> 'kind', 'thread', 'comment'),
  'comment', action -> 'thread')
WHERE action ->> 'kind' IN ('threadStarted', 'threadClosed', 'threadReopened', 'threadArchived');
