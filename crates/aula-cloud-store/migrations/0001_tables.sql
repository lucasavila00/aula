-- docs/contracts/stored-data.md says what each column means.

-- The spaces: each one has its projects and its people. The settings file has the name of a space, its provider and its
-- forced admin.
CREATE TABLE spaces (
  -- A UUID. It never changes.
  id TEXT PRIMARY KEY,
  -- The first part of each path of the space. It never changes: the public links have it.
  address TEXT NOT NULL UNIQUE
);

-- The accounts: each person who signed in one time or more. Only this table has an email: the others name a person by
-- the id.
CREATE TABLE people (
  -- A UUID. It never changes.
  id TEXT PRIMARY KEY,
  -- In lower case. Each yes of the issuer writes the one that it gives. Two accounts can have the same one.
  email TEXT NOT NULL,
  code_mode BOOLEAN NOT NULL DEFAULT FALSE,
  -- Whether the web app shows the archived projects. It counts only in a space where the person is an admin.
  show_archived BOOLEAN NOT NULL DEFAULT FALSE,
  -- The first sign-in.
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Who a person is at an issuer. A row never changes.
CREATE TABLE identities (
  issuer TEXT NOT NULL,
  -- The id of the person at the issuer.
  subject TEXT NOT NULL,
  -- Deferred: the first sign-in writes this row before that of the account, so two at the same time make one account.
  person TEXT NOT NULL REFERENCES people (id) DEFERRABLE INITIALLY DEFERRED,
  PRIMARY KEY (issuer, subject)
);

-- Who came into a space, and their level there. A row alone does not open the space: the person needs a sign-in with the
-- provider of the space (docs/adr/77-a-space-names-its-provider.md).
CREATE TABLE members (
  space TEXT NOT NULL REFERENCES spaces (id),
  person TEXT NOT NULL REFERENCES people (id),
  -- Not the level of the forced admin of the space: `level` of crates/aula-cloud-bff/src/spaces.rs.
  level TEXT NOT NULL DEFAULT 'write' CHECK (level IN ('write', 'admin')),
  -- The admin who set the level. NULL: nobody changed it.
  level_by TEXT REFERENCES people (id),
  level_at TIMESTAMPTZ,
  PRIMARY KEY (space, person),
  CHECK ((level_by IS NULL) = (level_at IS NULL))
);

-- A project has an id that never changes and one or more addresses.
CREATE TABLE projects (
  -- A UUID.
  id TEXT PRIMARY KEY,
  -- It never changes.
  space TEXT NOT NULL REFERENCES spaces (id),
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
  -- For the references of the tables that have a space too: their space is that of their project.
  UNIQUE (id, space),
  CHECK ((archived_by IS NULL) = (archived_at IS NULL)),
  CHECK ((visibility_by IS NULL) = (visibility_at IS NULL))
);

-- The link id of each video of a build that passed: the end of its link /<space>/v/<link id>. The end of the build writes
-- it, and a row never changes: in a space, a link id is of one project forever, as an address.
CREATE TABLE link_ids (
  space TEXT NOT NULL,
  link_id TEXT NOT NULL,
  project TEXT NOT NULL,
  PRIMARY KEY (space, link_id),
  FOREIGN KEY (project, space) REFERENCES projects (id, space)
);

CREATE TABLE project_addresses (
  space TEXT NOT NULL,
  address TEXT NOT NULL,
  project TEXT NOT NULL,
  main BOOLEAN NOT NULL,
  -- An address opens one project only of its space.
  PRIMARY KEY (space, address),
  FOREIGN KEY (project, space) REFERENCES projects (id, space)
);
-- A project has one main address.
CREATE UNIQUE INDEX project_addresses_main ON project_addresses (project) WHERE main;

-- One row for each action of a person or an agent. A higher id is a newer action.
CREATE TABLE activity (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  space TEXT NOT NULL REFERENCES spaces (id),
  at TIMESTAMPTZ NOT NULL,
  person TEXT NOT NULL REFERENCES people (id),
  -- 'web': the person did it on a page. 'mcp': their agent did it with a tool, or pushed.
  platform TEXT NOT NULL CHECK (platform IN ('web', 'mcp')),
  -- The JSON of an `Action` of ../src/activity.rs.
  action JSONB NOT NULL,
  -- The project of the action. NULL: the action is of no project, and only an admin sees it.
  project TEXT GENERATED ALWAYS AS (action ->> 'project') STORED,
  FOREIGN KEY (project, space) REFERENCES projects (id, space)
);
CREATE INDEX activity_space ON activity (space, id);

-- The queue of the git + build server, and each job that ended. The table of the kind of a job has the rest of it.
CREATE TABLE jobs (
  -- For a build: `<project id>@<commit>/<n>`. For an export: a UUID.
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('build', 'export')),
  project TEXT NOT NULL REFERENCES projects (id),
  asked_by TEXT NOT NULL REFERENCES people (id),
  -- As in `activity`.
  platform TEXT NOT NULL CHECK (platform IN ('web', 'mcp')),
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'passed', 'failed', 'refused', 'stopped')),
  step TEXT,
  -- How much of its work is done, from 0 to 100. NULL: the job does not say it.
  percent BIGINT CHECK (percent BETWEEN 0 AND 100),
  -- The first line of its first error.
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  queued_at TIMESTAMPTZ,
  -- The time when the job went to the top of the queue. NULL: its place is by queued_at.
  moved_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  -- The person who stopped the job. NULL: no person did.
  stopped_by TEXT REFERENCES people (id),
  -- How many jobs before this one, for the same request, lost their task.
  stalled BIGINT NOT NULL DEFAULT 0,
  -- Whether the queue made the job, after one that a stop of the server ended. It does not count for the limit of
  -- an hour.
  by_queue BOOLEAN NOT NULL DEFAULT FALSE,
  -- The SHA-256 of its log: the object `logs/<log>`. NULL: the lines are in `job_log`.
  log TEXT,
  CHECK ((state IN ('queued', 'running')) = (ended_at IS NULL))
);
CREATE INDEX jobs_project_created_at ON jobs (project, created_at);
-- The list of the builds of all the projects.
CREATE INDEX jobs_created_at ON jobs (created_at, id);
CREATE INDEX jobs_asked_by_queued_at ON jobs (asked_by, queued_at);
-- The queue: the jobs that wait or run.
CREATE INDEX jobs_active ON jobs (state) WHERE state IN ('queued', 'running');

-- The logs of the jobs: a row for each line. A row never changes.
CREATE TABLE job_log (
  job TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  -- The place of the line in the log of the job. The first is 1.
  n BIGINT NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  -- The step that ran, for example `npm ci`.
  step TEXT NOT NULL,
  -- NULL: the step started.
  text TEXT,
  -- Whether the line is of the error that ended the job.
  error BOOLEAN NOT NULL,
  PRIMARY KEY (job, n)
);

-- What only a build has. The row of its job has its project, its state and its times.
CREATE TABLE builds (
  -- The id has the project, the commit and `n`: two builds never have the same three.
  job TEXT PRIMARY KEY REFERENCES jobs (id) ON DELETE CASCADE,
  branch TEXT NOT NULL,
  "commit" TEXT NOT NULL,
  -- The first line of the message of the commit.
  subject TEXT NOT NULL,
  n BIGINT NOT NULL,
  -- The SHA-256 of its site file: the object `sites/<site>`. A build that passed has one, and no other build.
  site TEXT,
  -- The SHA-256 of its result file: the object `results/<result>`. NULL: the build did not end.
  result TEXT,
  warnings BIGINT NOT NULL DEFAULT 0,
  -- The sentences that the speech server spoke for it, and their characters.
  new_sentences BIGINT NOT NULL DEFAULT 0,
  new_characters BIGINT NOT NULL DEFAULT 0,
  CHECK (site IS NULL OR result IS NOT NULL)
);
CREATE INDEX builds_commit ON builds ("commit", n);
CREATE INDEX builds_site ON builds (site);

-- One row for each MP4 file that the server makes. Equal requests have one row while it waits, runs or has its file. The row of its job has who asked, its project, its state and its times.
CREATE TABLE exports (
  -- A UUID. The file is the object `exports/<id>.mp4`.
  id TEXT PRIMARY KEY,
  -- Its job. After a stop of the server, it is the job that does the work again.
  job TEXT NOT NULL UNIQUE REFERENCES jobs (id),
  -- The build that has the video: a build that passed. It gives the commit and the saved files.
  build TEXT NOT NULL REFERENCES builds (job),
  video TEXT NOT NULL,
  -- The id of the voice.
  narrator TEXT NOT NULL,
  height BIGINT NOT NULL CHECK (height IN (720, 1080)),
  fps BIGINT NOT NULL CHECK (fps IN (30, 60)),
  captions TEXT NOT NULL CHECK (captions IN ('track', 'picture', 'off')),
  -- The hash of the project and of all that decides the bytes of the file. NULL: a newer row took its place.
  content TEXT UNIQUE,
  asked_at TIMESTAMPTZ NOT NULL,
  -- The bytes of the file, and the end of its time. NULL: the job did not make the file.
  size BIGINT,
  expires_at TIMESTAMPTZ,
  CHECK ((size IS NULL) = (expires_at IS NULL))
);
CREATE INDEX exports_asked_at ON exports (asked_at, id);

-- The columns that repeat git are a copy: docs/adr/31-cloud-git-owns-the-work.md.

-- One row for each draft. A push and a close change it.
CREATE TABLE drafts (
  project TEXT NOT NULL REFERENCES projects (id),
  branch TEXT NOT NULL,
  name TEXT NOT NULL,
  -- The newest commit.
  head TEXT NOT NULL,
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
  -- What it changed, in one line. A copy: the site files of its build and of the version before it are the source.
  summary TEXT NOT NULL,
  PRIMARY KEY (project, number),
  UNIQUE (project, "commit"),
  UNIQUE (project, draft),
  FOREIGN KEY (project, draft) REFERENCES drafts (project, branch)
);

-- The issues on the videos. An open issue has closed_at NULL.
CREATE TABLE issues (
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
  -- NULL for an issue that is not archived. No list shows an archived issue.
  archived_at TIMESTAMPTZ,
  -- For the reference of `fixes`: a draft fixes only issues of its project.
  UNIQUE (id, project),
  FOREIGN KEY (project, closed_in) REFERENCES versions (project, "commit"),
  -- A closed issue has a person or a version, and a person gives a text.
  CHECK (num_nonnulls(closed_by, closed_in) = num_nonnulls(closed_at)),
  CHECK ((closed_by IS NULL) = (closed_text IS NULL))
);
CREATE INDEX issues_open ON issues (project) WHERE closed_at IS NULL AND archived_at IS NULL;

-- The issues that each draft fixes: its publish closes them.
CREATE TABLE fixes (
  project TEXT NOT NULL,
  branch TEXT NOT NULL,
  issue TEXT NOT NULL,
  PRIMARY KEY (project, branch, issue),
  FOREIGN KEY (project, branch) REFERENCES drafts (project, branch),
  FOREIGN KEY (issue, project) REFERENCES issues (id, project)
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

-- One row: what the two servers must know of each other.
CREATE TABLE s2s (
  one BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (one),
  -- The token of the requests from the frontend server to the git + build server. Each server reads it when it starts.
  token TEXT NOT NULL DEFAULT replace(gen_random_uuid()::TEXT || gen_random_uuid()::TEXT, '-', '')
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

-- What an issuer gave for one person, to one browser or to one MCP client. The identity gives the person.
CREATE TABLE sign_ins (
  -- A signed link has this id: no later sign-in can get it.
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  -- The client id of aula-cloud at the issuer: the refresh token is of this client. The issuer and the client are the
  -- provider of the sign-in, and it opens only the spaces that name them.
  client TEXT NOT NULL,
  -- The refresh token of the issuer, encrypted with a key of `TOKEN_SIGNING_SECRET`. The issuer and the `subject` are
  -- its associated data: it cannot be read in the row of another identity.
  upstream BYTEA NOT NULL,
  -- The last time that the issuer said yes.
  confirmed_at TIMESTAMPTZ NOT NULL,
  -- The last time that the issuer said no yes and no no, and whether it was down then: the requests of the next
  -- seconds do not ask it again.
  unknown_at TIMESTAMPTZ,
  unknown_down BOOLEAN,
  -- The SHA-256 of the cookie of the browser. NULL for an MCP client.
  cookie TEXT UNIQUE,
  FOREIGN KEY (issuer, subject) REFERENCES identities (issuer, subject),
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
  -- The space of the MCP server that its tokens open.
  space TEXT NOT NULL REFERENCES spaces (id),
  -- The MCP client.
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

-- The secret URLs that an admin makes: `<app>/<space>/speech/<secret>`. A row is never deleted.
CREATE TABLE narration_urls (
  -- A higher id is a newer URL.
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  space TEXT NOT NULL REFERENCES spaces (id),
  -- The SHA-256 of the secret, in hexadecimal.
  secret_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  made_by TEXT NOT NULL REFERENCES people (id),
  made_at TIMESTAMPTZ NOT NULL,
  -- The end of its last day: 1, 7 or 30 times 24 hours after made_at.
  expires_at TIMESTAMPTZ NOT NULL,
  -- The admin who expired it before that time. NULL: nobody did.
  expired_by TEXT REFERENCES people (id),
  expired_at TIMESTAMPTZ,
  -- The new sentences that it spoke, and their characters.
  sentences BIGINT NOT NULL DEFAULT 0,
  characters BIGINT NOT NULL DEFAULT 0,
  -- NULL: nobody used it.
  used_at TIMESTAMPTZ,
  CHECK ((expired_by IS NULL) = (expired_at IS NULL))
);
