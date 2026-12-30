-- A comment on a draft has its sentence and the revision that the person watched, as an issue has. Its tables have the name that
-- people read.

ALTER TABLE draft_threads RENAME TO draft_comments;
ALTER INDEX draft_threads_draft RENAME TO draft_comments_draft;
ALTER TABLE draft_messages RENAME TO draft_comment_messages;
ALTER TABLE draft_comment_messages RENAME COLUMN thread TO comment;
ALTER INDEX draft_messages_thread RENAME TO draft_comment_messages_comment;
ALTER SEQUENCE draft_messages_id_seq RENAME TO draft_comment_messages_id_seq;

-- The constraints have the names that Postgres gave them: the table, the columns and the kind.
DO $$
DECLARE one RECORD;
BEGIN
  FOR one IN
    SELECT conname AS old, conrelid::REGCLASS AS of_table,
      replace(replace(replace(conname, 'draft_messages_thread', 'draft_comment_messages_comment'),
        'draft_messages', 'draft_comment_messages'), 'draft_threads', 'draft_comments') AS new
    FROM pg_constraint
    WHERE conrelid IN ('draft_comments'::REGCLASS, 'draft_comment_messages'::REGCLASS)
  LOOP
    EXECUTE format('ALTER TABLE %s RENAME CONSTRAINT %I TO %I', one.of_table, one.old, one.new);
  END LOOP;
END $$;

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
