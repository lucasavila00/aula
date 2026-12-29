-- The page Narration lists the sentences and searches them. The table grows with each sentence, and no row goes away.

ALTER TABLE speech_calls
  -- What the search of the page reads. `plain` takes about 0.03 ms for each text: too long for a search that reads all the rows.
  ADD COLUMN searched TEXT NOT NULL GENERATED ALWAYS AS (plain(text || ' ' || voice)) STORED;
-- For the rows of one person or of a small organization, and for the people who have a row.
CREATE INDEX speech_calls_org_person ON speech_calls (org, person, id);
