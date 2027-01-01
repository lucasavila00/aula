-- The web app writes the sentence of an action in the language of the person, so a row has data and no English text.

-- What a run makes: the commit of a build, or the video, the version and the options of a file. The names of the version and of
-- the voice are those of the time of the action, so they come from the old text:
-- `download 123 (MP4 of Bonds, v12, George, 1080p, 60 fps)`.
UPDATE activity SET action = (action - 'title') || jsonb_build_object('makes', made.makes)
FROM (
  SELECT activity.id, jsonb_build_object('kind', 'build', 'commit', builds."commit") AS makes
  FROM activity JOIN builds ON builds.task = (action ->> 'task')::BIGINT
  UNION ALL
  SELECT activity.id, jsonb_build_object('kind', 'download', 'title', downloads.title, 'version', names[1],
    'options', jsonb_build_object('height', height, 'fps', fps, 'captions', captions, 'voice', names[2]))
  FROM activity JOIN downloads ON downloads.task = (action ->> 'task')::BIGINT
    CROSS JOIN LATERAL regexp_match(
      substr(action ->> 'title', length('download ' || downloads.task || ' (MP4 of ' || downloads.title || ', ') + 1),
      '^(.*), ([^,]+), \d+p, \d+ fps') AS names
) AS made
WHERE made.id = activity.id AND action ? 'title';

-- The admins that a person added and removed. Each was a setting with the name `bruno@example.com is an install admin`.
UPDATE install_activity SET action = jsonb_build_object(
  'kind', CASE action ->> 'became' WHEN 'on' THEN 'adminAdded' ELSE 'adminRemoved' END,
  'email', substring(action ->> 'setting' FROM '^(.*) is an install admin$'))
WHERE action ->> 'kind' = 'settingChanged' AND action ->> 'setting' LIKE '% is an install admin';

-- A value as data: `$10`, `25 MB`, `on`, `Claude, then Claude Team` or `30`.
CREATE FUNCTION value_of(value TEXT) RETURNS JSONB LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN value LIKE '$%' THEN jsonb_build_object('kind', 'dollars', 'value', substr(value, 2)::NUMERIC)
    WHEN value LIKE '% MB' THEN jsonb_build_object('kind', 'megabytes', 'value', split_part(value, ' ', 1)::BIGINT)
    WHEN value IN ('on', 'off') THEN jsonb_build_object('kind', 'switch', 'value', value = 'on')
    WHEN value LIKE 'Claude%' THEN jsonb_build_object('kind', 'setups', 'value', (
      SELECT jsonb_agg(CASE setup WHEN 'Claude' THEN 'claude' ELSE 'claudeTeam' END ORDER BY place)
      FROM unnest(string_to_array(value, ', then ')) WITH ORDINALITY AS setups (setup, place)))
    ELSE jsonb_build_object('kind', 'count', 'value', value::BIGINT)
  END
$$;
UPDATE install_activity SET action = jsonb_build_object('kind', 'settingChanged', 'setting', settings.id,
  'was', value_of(action ->> 'was'), 'became', value_of(action ->> 'became'))
FROM (VALUES
  ('Speech per hour', 'speechDollarsPerPersonPerHour'), ('Speech per day', 'speechDollarsPerPersonPerDay'),
  ('Speech per week', 'speechDollarsPerPersonPerWeek'), ('Sentences per hour', 'speechCallsPerPersonPerHour'),
  ('Builds per hour', 'buildsPerPersonPerHour'), ('Git tokens per hour', 'gitTokensPerPersonPerHour'),
  ('Tool calls per hour', 'mcpToolCallsPerPersonPerHour'), ('Largest file in a push', 'maxFileMegabytes'),
  ('Media of a project', 'maxProjectMediaMegabytes'), ('People can make organizations', 'canCreateOrgs'),
  ('Organizations can add everyone who signs in', 'canAutoJoin'), ('Ways to connect', 'agentSetups')
) AS settings (label, id)
WHERE action ->> 'kind' = 'settingChanged' AND action ->> 'setting' = settings.label;
DROP FUNCTION value_of(TEXT);
-- `New people join` was the organization of the people who sign in: `ACME (acme)`, or `No organization`.
UPDATE install_activity SET action = jsonb_build_object('kind', 'autoJoinOrgChanged',
  'was', NULLIF(action ->> 'was', 'No organization'), 'became', NULLIF(action ->> 'became', 'No organization'))
WHERE action ->> 'kind' = 'settingChanged' AND action ->> 'setting' = 'New people join';
