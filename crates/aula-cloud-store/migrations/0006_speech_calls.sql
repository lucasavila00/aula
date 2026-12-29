-- Each answer to a sentence gets a row with its person and its cost, in place of the counts of the builds and the narration URLs.

-- One row for each sentence that the git + build server answered. The voices of aula have none: they are free. A row
-- never changes.
CREATE TABLE speech_calls (
  -- A higher id is a newer answer.
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org TEXT NOT NULL REFERENCES orgs (id),
  -- The person who asked for the run, or who made the narration URL.
  person TEXT NOT NULL REFERENCES people (id),
  -- The time of the answer.
  at TIMESTAMPTZ NOT NULL,
  -- The run of the build. NULL: a narration URL.
  run BIGINT REFERENCES runs (id),
  voice TEXT NOT NULL,
  text TEXT NOT NULL,
  -- 'new': the speech server spoke it. 'cached': the install had its sound. 'failed': the answer was an error.
  result TEXT NOT NULL CHECK (result IN ('new', 'cached', 'failed')),
  -- What the speech server took, in millionths of a US dollar. 0: it gave no cost, or the sentence is 'cached'.
  cost_microdollars BIGINT NOT NULL CHECK (cost_microdollars >= 0)
);
-- For the sums of the limits of a person: only a row with a cost changes them.
CREATE INDEX speech_calls_person_at ON speech_calls (person, at) WHERE cost_microdollars > 0;
CREATE INDEX speech_calls_run ON speech_calls (run);

ALTER TABLE builds DROP COLUMN new_sentences, DROP COLUMN new_characters;
ALTER TABLE narration_urls DROP COLUMN sentences, DROP COLUMN characters;
