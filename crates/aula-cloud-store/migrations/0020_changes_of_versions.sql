-- What a version changed is data: each page writes it in the language of the person. NULL: it is the first version.
-- An old text is "1 video added, 2 removed, 7 unchanged. The project changed.", or "3 videos: 1 new, 2 unchanged.".

CREATE FUNCTION count_of(summary TEXT, word TEXT) RETURNS BIGINT LANGUAGE SQL AS $$
  SELECT COALESCE(substring(summary FROM '([0-9]+)(?: videos?)? ' || word || '\M')::BIGINT, 0)
$$;
ALTER TABLE versions ADD COLUMN changes JSONB;
UPDATE versions SET changes = jsonb_build_object(
  'added', count_of(summary, '(?:added|new)'),
  'removed', count_of(summary, 'removed'),
  'changed', count_of(summary, 'changed'),
  'same', count_of(summary, 'unchanged'),
  'project', summary LIKE '%The project changed.'
) WHERE summary <> 'The first version.';
ALTER TABLE versions DROP COLUMN summary;
DROP FUNCTION count_of;
