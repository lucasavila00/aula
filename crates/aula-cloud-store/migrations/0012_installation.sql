-- The settings of the installation, its admins and their actions, and the config that the two servers share.
-- docs/cloud/install.md says what each one is.

-- The settings that an admin changes on the page Installation settings. Each server reads them again each minute.
CREATE TABLE settings (
  one BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (one),
  -- What one person does in one hour.
  builds_per_person_per_hour INTEGER NOT NULL CHECK (builds_per_person_per_hour > 0),
  git_tokens_per_person_per_hour INTEGER NOT NULL CHECK (git_tokens_per_person_per_hour > 0),
  mcp_tool_calls_per_person_per_hour INTEGER NOT NULL CHECK (mcp_tool_calls_per_person_per_hour > 0),
  speech_calls_per_person_per_hour INTEGER NOT NULL CHECK (speech_calls_per_person_per_hour > 0),
  -- The cost of the speech of one person, in millionths of a US dollar.
  speech_microdollars_per_person_per_hour BIGINT NOT NULL CHECK (speech_microdollars_per_person_per_hour > 0),
  speech_microdollars_per_person_per_day BIGINT NOT NULL CHECK (speech_microdollars_per_person_per_day > 0),
  speech_microdollars_per_person_per_week BIGINT NOT NULL CHECK (speech_microdollars_per_person_per_week > 0),
  -- The largest file in a push, and the clips and the pictures of all the videos of a project together, in 10^6 bytes.
  max_file_megabytes INTEGER NOT NULL CHECK (max_file_megabytes > 0),
  max_project_media_megabytes INTEGER NOT NULL CHECK (max_project_media_megabytes > 0),
  -- Whether people can make organizations.
  can_create_orgs BOOLEAN NOT NULL,
  -- The organization that each person joins when they sign in. NULL: none.
  auto_join_org TEXT REFERENCES orgs (id),
  -- The ways to connect an agent, in the order of the web app: 'claude' and 'claudeTeam', each one time.
  agent_setups TEXT[] NOT NULL CHECK (cardinality(agent_setups) > 0 AND agent_setups <@ ARRAY['claude', 'claudeTeam'])
);
INSERT INTO settings (
  builds_per_person_per_hour, git_tokens_per_person_per_hour, mcp_tool_calls_per_person_per_hour,
  speech_calls_per_person_per_hour, speech_microdollars_per_person_per_hour, speech_microdollars_per_person_per_day,
  speech_microdollars_per_person_per_week, max_file_megabytes, max_project_media_megabytes, can_create_orgs, agent_setups
) VALUES (30, 30, 600, 3000, 4000000, 10000000, 30000000, 50, 500, FALSE, ARRAY['claude']);

-- The config of aula-cloud-bff.jsonc that the git + build server needs too. The frontend server writes the row at each
-- start. No row: it did not start yet.
CREATE TABLE shared_config (
  one BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (one),
  app_url TEXT NOT NULL,
  video_language TEXT NOT NULL,
  s3_endpoint_url TEXT NOT NULL,
  s3_region TEXT NOT NULL,
  s3_bucket_name TEXT NOT NULL
);

-- Whether the person is an admin of the installation: docs/adr/65-two-access-levels.md. Not the one of
-- `installationAdminEmail`: the config file says who that is.
ALTER TABLE people ADD COLUMN installation_admin BOOLEAN NOT NULL DEFAULT FALSE;

-- What the admins of the installation did.
CREATE TABLE installation_activity (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL,
  person TEXT NOT NULL REFERENCES people (id),
  -- The JSON of an `InstallationAction` of ../src/installation_activity.rs.
  action JSONB NOT NULL
);
