-- A narration URL is a signed token, so it needs no row. Each sentence of one counts for the hourly limit of its person.

DROP TABLE narration_urls;

-- 'tool': a call of a tool. 'token': a write token of the tool remote. 'sentence': a sentence of a narration URL.
ALTER TABLE starts
  DROP CONSTRAINT starts_kind_check,
  ADD CONSTRAINT starts_kind_check CHECK (kind IN ('tool', 'token', 'sentence'));
