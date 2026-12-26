-- docs/contracts/stored-data.md says what each column means.

-- Each person who signed in one time or more. Only this table has an email: the others name a person by the id.
CREATE TABLE people (
  -- A UUID. It never changes.
  id TEXT PRIMARY KEY,
  -- The id of the person at the issuer.
  subject TEXT NOT NULL UNIQUE,
  -- In lower case. Each sign-in writes the one that the issuer gives.
  email TEXT NOT NULL,
  -- Not the level of the forced admin: `level_of` of crates/aula-cloud-bff/src/levels.rs.
  level TEXT NOT NULL DEFAULT 'write' CHECK (level IN ('write', 'admin')),
  -- The admin who set the level. NULL: nobody changed it.
  level_by TEXT REFERENCES people (id),
  level_at TIMESTAMPTZ,
  code_mode BOOLEAN NOT NULL DEFAULT FALSE,
  -- Whether the web app shows the archived projects. It counts only for an admin.
  show_archived BOOLEAN NOT NULL DEFAULT FALSE,
  -- The first sign-in.
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((level_by IS NULL) = (level_at IS NULL))
);

-- A project has an id that never changes and one or more addresses.
CREATE TABLE projects (
  -- A UUID.
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- NULL for a project that is not archived.
  archived_by TEXT REFERENCES people (id),
  archived_at TIMESTAMPTZ,
  -- Who can watch the published videos. 'public-unlisted': anyone with the link of one. 'public-listed': anyone,
  -- and the pages of the project list them (crates/aula-cloud-bff/src/strangers.rs).
  visibility TEXT NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('private', 'public-unlisted', 'public-listed')),
  -- The admin who set the visibility. NULL: nobody changed it.
  visibility_by TEXT REFERENCES people (id),
  visibility_at TIMESTAMPTZ,
  CHECK ((archived_by IS NULL) = (archived_at IS NULL)),
  CHECK ((visibility_by IS NULL) = (visibility_at IS NULL))
);

-- The link id of each video that was published: the end of its link /v/<link id>. The publish writes it, and a row never
-- changes: a link id is of one project forever, as an address.
CREATE TABLE link_ids (
  link_id TEXT PRIMARY KEY,
  project TEXT NOT NULL REFERENCES projects (id)
);

CREATE TABLE project_addresses (
  -- The primary key: an address opens one project only.
  address TEXT PRIMARY KEY,
  project TEXT NOT NULL REFERENCES projects (id),
  main BOOLEAN NOT NULL
);
-- A project has one main address.
CREATE UNIQUE INDEX project_addresses_main ON project_addresses (project) WHERE main;

-- One row for each action of a person or an agent in a project. A higher id is a newer action.
CREATE TABLE activity (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL,
  person TEXT NOT NULL REFERENCES people (id),
  -- 'web': the person did it on a page. 'mcp': their agent did it with a tool, or pushed.
  platform TEXT NOT NULL CHECK (platform IN ('web', 'mcp')),
  -- The JSON of an `Action` of ../src/activity.rs.
  action JSONB NOT NULL,
  -- The project of the action. Each action has one.
  project TEXT NOT NULL GENERATED ALWAYS AS (action ->> 'project') STORED REFERENCES projects (id)
);

-- The site of each build that passed. A row never changes. A publish shares the site of its draft.
CREATE TABLE sites (
  site TEXT PRIMARY KEY,
  project TEXT NOT NULL REFERENCES projects (id),
  -- The JSON of a `BuildSite`: what the root of the site is, and its playlists.
  playlists JSONB NOT NULL,
  -- For the references: a build and a video are of the project of their site.
  UNIQUE (site, project)
);

CREATE TABLE builds (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL REFERENCES projects (id),
  branch TEXT NOT NULL,
  "commit" TEXT NOT NULL,
  -- The first line of the message of the commit.
  subject TEXT NOT NULL,
  n BIGINT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'passed', 'failed', 'refused', 'stopped')),
  step TEXT,
  -- A build that passed has a site, and no other build has one.
  site TEXT,
  error TEXT,
  pushed_by TEXT NOT NULL REFERENCES people (id),
  -- As in `activity`.
  platform TEXT NOT NULL CHECK (platform IN ('web', 'mcp')),
  created_at TIMESTAMPTZ NOT NULL,
  queued_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  warnings BIGINT NOT NULL DEFAULT 0,
  -- The JSON of a `BuildResult` of ../src/stored.rs, written with the end of the build. JSON and not JSONB: the server
  -- only reads it as a whole.
  result JSON,
  -- The lock of a running build: a random token of the task that took it, and the time when it expires.
  lock_token TEXT,
  lock_until TIMESTAMPTZ,
  -- How many builds before this one, for the same request, lost their lock.
  stalled BIGINT NOT NULL DEFAULT 0,
  -- Whether the queue made the build, after one that a stop of the server ended. It does not count for the limit of
  -- an hour.
  by_queue BOOLEAN NOT NULL DEFAULT FALSE,
  -- The time when the build went to the top of the queue. NULL: its place is by queued_at.
  moved_at TIMESTAMPTZ,
  -- The person who stopped the build. NULL: no person did.
  stopped_by TEXT REFERENCES people (id),
  CHECK ((state = 'passed') = (site IS NOT NULL)),
  CHECK ((lock_token IS NULL) = (lock_until IS NULL)),
  -- At the commit: the end of a build writes its row before the row of its site.
  FOREIGN KEY (site, project) REFERENCES sites (site, project) DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX builds_commit_n ON builds (project, "commit", n);
CREATE INDEX builds_project_created_at ON builds (project, created_at);
CREATE INDEX builds_pushed_by_queued_at ON builds (pushed_by, queued_at);
CREATE INDEX builds_site ON builds (site);

-- The logs of the builds: a row for each line. A row never changes.
CREATE TABLE build_log (
  build TEXT NOT NULL REFERENCES builds (id) ON DELETE CASCADE,
  -- The place of the line in the log of the build. The first is 1.
  n BIGINT NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  -- The step that ran, for example `npm ci`.
  step TEXT NOT NULL,
  -- NULL: the step started.
  text TEXT,
  -- Whether the line is of the error that ended the build.
  error BOOLEAN NOT NULL,
  PRIMARY KEY (build, n)
);

-- The videos of the sites: what a viewer loads, and what each video says. A row never changes.
CREATE TABLE site_videos (
  site TEXT NOT NULL,
  project TEXT NOT NULL,
  video TEXT NOT NULL,
  -- `linkId` of its `AulaVideo`. It is in `link_ids` only after a publish.
  link_id TEXT NOT NULL,
  -- The order of the videos in the site.
  place BIGINT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  -- How many chapters it has.
  chapters BIGINT NOT NULL,
  -- Its length with `narrator`.
  seconds DOUBLE PRECISION NOT NULL,
  -- The path of the data of its page in the site: `<video>/page-<hash>.json`.
  page TEXT NOT NULL,
  -- The SHA-256 of its picture, a PNG: the object `files/<picture>`.
  picture TEXT NOT NULL,
  -- Its first narrator, and each of its prebuilt voices.
  narrator TEXT NOT NULL,
  voices TEXT[] NOT NULL,
  -- The version of aula that made it, and so of its player.
  aula TEXT NOT NULL,
  -- What its player reads of `aula-host.json`, as the CLI wrote it.
  player JSONB NOT NULL,
  -- The JSON of its files: a `StoredFile` of ../src/sites.rs for each path in the site.
  files JSONB NOT NULL,
  -- What it says and shows: the JSON of a `SnapshotVideo` of crates/aula-contract. JSON and not JSONB: the servers only
  -- read it as a whole, and JSONB refuses the character NUL.
  snapshot JSON NOT NULL,
  -- When its parts start: the JSON of a `Starts` of crates/aula-contract for each of its `voices`.
  starts JSON NOT NULL,
  PRIMARY KEY (site, video),
  UNIQUE (site, link_id),
  FOREIGN KEY (site, project) REFERENCES sites (site, project)
);
CREATE INDEX site_videos_project_picture ON site_videos (project, picture);

-- The columns that repeat git are a copy: docs/adr/31-cloud-git-owns-the-work.md.

-- One row for each draft. A push and a close change it.
CREATE TABLE drafts (
  project TEXT NOT NULL REFERENCES projects (id),
  branch TEXT NOT NULL,
  name TEXT NOT NULL,
  -- The newest commit, and the first line of its message.
  head TEXT NOT NULL,
  subject TEXT NOT NULL,
  -- The person who pushed the head. NULL: the push lost its row, and nobody had the email of the commit.
  pushed_by TEXT REFERENCES people (id),
  -- The time of the push of the head, or of its commit when the push lost its row.
  pushed_at TIMESTAMPTZ NOT NULL,
  -- NULL: the draft is not closed. A push opens it again.
  closed_at TIMESTAMPTZ,
  -- NULL also when the server stopped between the close in git and the row.
  closed_by TEXT REFERENCES people (id),
  PRIMARY KEY (project, branch),
  CHECK (closed_by IS NULL OR closed_at IS NOT NULL)
);

-- One row for each published version. A row never changes.
CREATE TABLE versions (
  project TEXT NOT NULL,
  -- 1 is the first.
  number BIGINT NOT NULL,
  -- The commit of main.
  "commit" TEXT NOT NULL,
  -- The branch of the draft that it published, and the head of that draft.
  draft TEXT NOT NULL,
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  published_by TEXT NOT NULL REFERENCES people (id),
  published_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (project, number),
  UNIQUE (project, "commit"),
  UNIQUE (project, draft),
  FOREIGN KEY (project, draft) REFERENCES drafts (project, branch)
);

-- The comments on the videos. An open comment has closed_at NULL.
CREATE TABLE comments (
  -- A UUID.
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL REFERENCES projects (id),
  video TEXT NOT NULL,
  -- The paragraph that the narrator said, and its place: the chapter, and the number in the chapter, from 1.
  chapter TEXT NOT NULL,
  number BIGINT NOT NULL,
  paragraph TEXT NOT NULL,
  -- The commit that the person watched.
  "commit" TEXT NOT NULL,
  text TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES people (id),
  -- 'web': the person wrote it on a page. 'mcp': their agent wrote it with a tool.
  platform TEXT NOT NULL CHECK (platform IN ('web', 'mcp')),
  created_at TIMESTAMPTZ NOT NULL,
  -- The person who closed it and why, or the commit of main of the version that closed it.
  closed_by TEXT REFERENCES people (id),
  closed_text TEXT,
  closed_in TEXT,
  closed_at TIMESTAMPTZ,
  -- NULL for a comment that is not archived. No list shows an archived comment.
  archived_at TIMESTAMPTZ,
  -- For the reference of `fixes`: a draft fixes only comments of its project.
  UNIQUE (id, project),
  FOREIGN KEY (project, closed_in) REFERENCES versions (project, "commit"),
  -- A closed comment has a person or a version, and a person gives a text.
  CHECK (num_nonnulls(closed_by, closed_in) = num_nonnulls(closed_at)),
  CHECK ((closed_by IS NULL) = (closed_text IS NULL))
);
CREATE INDEX comments_open ON comments (project) WHERE closed_at IS NULL AND archived_at IS NULL;

-- The comments that each draft fixes: its publish closes them.
CREATE TABLE fixes (
  project TEXT NOT NULL,
  branch TEXT NOT NULL,
  comment TEXT NOT NULL,
  PRIMARY KEY (project, branch, comment),
  FOREIGN KEY (project, branch) REFERENCES drafts (project, branch),
  FOREIGN KEY (comment, project) REFERENCES comments (id, project)
);

-- The threads of the drafts. An open thread stops the publish of its draft.
CREATE TABLE draft_threads (
  -- A UUID.
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  branch TEXT NOT NULL,
  -- What its last message with `did` says. The same transaction writes the two.
  open BOOLEAN NOT NULL,
  -- NULL for a thread that is not archived. An archived thread is not open for anything.
  archived_at TIMESTAMPTZ,
  FOREIGN KEY (project, branch) REFERENCES drafts (project, branch)
);
CREATE INDEX draft_threads_draft ON draft_threads (project, branch);

-- The messages of the threads. A higher id is a newer message. The first one of a thread starts it.
CREATE TABLE draft_messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  thread TEXT NOT NULL REFERENCES draft_threads (id),
  person TEXT NOT NULL REFERENCES people (id),
  -- 'web': the person wrote it on a page. 'mcp': their agent wrote it with a tool.
  platform TEXT NOT NULL CHECK (platform IN ('web', 'mcp')),
  at TIMESTAMPTZ NOT NULL,
  text TEXT NOT NULL CHECK (text <> ''),
  -- The head of the draft at that time.
  "commit" TEXT NOT NULL,
  -- 'open': it started the thread, or opened it again. 'close': it closed the thread. NULL: an answer.
  did TEXT CHECK (did IN ('open', 'close'))
);
CREATE INDEX draft_messages_thread ON draft_messages (thread);

-- One row: what the two servers must know of each other. The git + build server writes its limits here when it starts, so
-- they are in the settings of one server only.
CREATE TABLE s2s (
  one BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (one),
  -- The token of the requests from the frontend server to the git + build server. Each server reads it when it starts.
  token TEXT NOT NULL DEFAULT replace(gen_random_uuid()::TEXT || gen_random_uuid()::TEXT, '-', ''),
  -- `limits` of the settings of the git + build server. 0: it did not start yet.
  builds_per_person_per_hour BIGINT NOT NULL DEFAULT 0,
  builds_at_once BIGINT NOT NULL DEFAULT 0
);
INSERT INTO s2s DEFAULT VALUES;

-- The starts of the hourly limits.
CREATE TABLE starts (
  -- 'tool': a call of a tool. 'token': a write token of the tool remote.
  kind TEXT NOT NULL CHECK (kind IN ('tool', 'token')),
  person TEXT NOT NULL REFERENCES people (id),
  at TIMESTAMPTZ NOT NULL
);
CREATE INDEX starts_kind_person_at ON starts (kind, person, at);

-- The sign-ins and their keys. A secret, a code or a token is here only as its SHA-256, in hexadecimal: who
-- reads these tables cannot use it.

-- What the issuer gave for one person, to one browser or to one MCP client.
CREATE TABLE sign_ins (
  -- A signed link has this id: no later sign-in can get it.
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  person TEXT NOT NULL REFERENCES people (id),
  -- The refresh token of the issuer, encrypted with a key of `TOKEN_SIGNING_SECRET`. The `subject` of the person is
  -- its associated data: it cannot be read in the row of another person.
  upstream BYTEA NOT NULL,
  -- The last time that the issuer said yes.
  confirmed_at TIMESTAMPTZ NOT NULL,
  -- The last time that the issuer said no yes and no no, and whether it was down then: the requests of the next
  -- seconds do not ask it again.
  unknown_at TIMESTAMPTZ,
  unknown_down BOOLEAN,
  -- The SHA-256 of the cookie `aula-session`. NULL for an MCP client.
  cookie TEXT UNIQUE,
  CHECK ((unknown_at IS NULL) = (unknown_down IS NULL))
);
CREATE INDEX sign_ins_confirmed_at ON sign_ins (confirmed_at);

-- The consents that gave a complete sign-in: each one gives only one.
CREATE TABLE oauth_consents (
  -- The SHA-256 of the handle of the consent page.
  id TEXT PRIMARY KEY,
  -- After this time, no sign-in of the consent works.
  expires_at TIMESTAMPTZ NOT NULL
);

-- What a person allowed to an MCP client. Its id is the id of its sign-in.
CREATE TABLE oauth_grants (
  id BIGINT PRIMARY KEY REFERENCES sign_ins (id) ON DELETE CASCADE,
  client TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  scope TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  -- Whether the client used the code.
  code_used BOOLEAN NOT NULL DEFAULT FALSE,
  -- The client has 10 minutes to use the code.
  code_ends TIMESTAMPTZ NOT NULL
);

-- The refresh tokens of the grants, also the old ones: an old one that comes back ends its sign-in.
CREATE TABLE oauth_refresh_tokens (
  id TEXT PRIMARY KEY,
  "grant" BIGINT NOT NULL REFERENCES oauth_grants (id) ON DELETE CASCADE,
  -- NULL for the newest one. The one before it works until this time, and an older one has -infinity.
  accepted_until TIMESTAMPTZ
);
CREATE INDEX oauth_refresh_tokens_grant ON oauth_refresh_tokens ("grant");

-- The access tokens of the grants.
CREATE TABLE oauth_tokens (
  id TEXT PRIMARY KEY,
  "grant" BIGINT NOT NULL REFERENCES oauth_grants (id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX oauth_tokens_grant ON oauth_tokens ("grant");

-- The write tokens that the tool remote gives.
CREATE TABLE git_tokens (
  id TEXT PRIMARY KEY,
  sign_in BIGINT NOT NULL REFERENCES sign_ins (id) ON DELETE CASCADE,
  project TEXT NOT NULL REFERENCES projects (id),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX git_tokens_sign_in ON git_tokens (sign_in);
