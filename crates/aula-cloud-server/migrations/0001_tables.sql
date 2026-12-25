-- docs/contracts/stored-data.md says what each column means.

-- Each person who signed in one time or more. Only this table has an email: the others name a person by the id.
CREATE TABLE people (
  -- A UUID. It never changes.
  id TEXT PRIMARY KEY NOT NULL,
  -- The id of the person at the issuer.
  subject TEXT NOT NULL UNIQUE,
  -- In lower case. Each sign-in writes the one that the issuer gives.
  email TEXT NOT NULL,
  -- Not the level of the forced admin: src/levels.rs.
  level TEXT NOT NULL DEFAULT 'write' CHECK (level IN ('write', 'admin')),
  -- The admin who set the level. NULL: nobody changed it.
  level_by TEXT REFERENCES people (id),
  level_at TEXT,
  code_mode INTEGER NOT NULL DEFAULT 0,
  -- Whether the web app shows the archived projects. It counts only for an admin.
  show_archived INTEGER NOT NULL DEFAULT 0
);

-- A project has an id that never changes and one or more addresses.
CREATE TABLE projects (
  -- A UUID.
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  -- NULL for a project that is not archived.
  archived_by TEXT REFERENCES people (id),
  archived_at TEXT,
  -- Who can watch the published videos. 'public-unlisted': anyone with the link of one. 'public-listed': anyone,
  -- and the pages of the project list them (src/strangers.rs).
  visibility TEXT NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('private', 'public-unlisted', 'public-listed')),
  -- The admin who set the visibility. NULL: nobody changed it.
  visibility_by TEXT REFERENCES people (id),
  visibility_at TEXT
);

-- The key in the link /v/<key> of a published video. A new version makes the keys of its new videos. It never changes. It is not hashed: the page shows it again.
CREATE TABLE video_keys (
  project TEXT NOT NULL REFERENCES projects (id),
  video TEXT NOT NULL,
  key TEXT NOT NULL UNIQUE,
  PRIMARY KEY (project, video)
);

CREATE TABLE project_addresses (
  -- The primary key: an address opens one project only.
  address TEXT PRIMARY KEY NOT NULL,
  project TEXT NOT NULL REFERENCES projects (id),
  main INTEGER NOT NULL CHECK (main IN (0, 1))
);
-- A project has one main address.
CREATE UNIQUE INDEX project_addresses_main ON project_addresses (project) WHERE main = 1;

-- One row for each action of a person or an agent in a project. A higher id is a newer action.
CREATE TABLE activity (
  id INTEGER PRIMARY KEY NOT NULL,
  at TEXT NOT NULL,
  person TEXT NOT NULL REFERENCES people (id),
  -- 'web': the person did it on a page. 'mcp': their agent did it with a tool, or pushed.
  platform TEXT NOT NULL CHECK (platform IN ('web', 'mcp')),
  -- The JSON of an `Action` of src/activity.rs.
  action TEXT NOT NULL
);

CREATE TABLE builds (
  id TEXT PRIMARY KEY NOT NULL,
  project TEXT NOT NULL,
  branch TEXT NOT NULL,
  "commit" TEXT NOT NULL,
  n INTEGER NOT NULL,
  state TEXT NOT NULL,
  step TEXT,
  site TEXT,
  error TEXT,
  pushed_by TEXT NOT NULL REFERENCES people (id),
  -- As in `activity`.
  platform TEXT NOT NULL CHECK (platform IN ('web', 'mcp')),
  created_at TEXT NOT NULL,
  queued_at TEXT,
  started_at TEXT,
  ended_at TEXT,
  warnings INTEGER NOT NULL DEFAULT 0,
  -- The lock of a running build: a random token of the task that took it, and the time when it expires.
  lock_token TEXT,
  lock_until TEXT,
  -- How many builds before this one, for the same request, lost their lock.
  stalled INTEGER NOT NULL DEFAULT 0,
  -- The time when the build went to the top of the queue. NULL: its place is by queued_at.
  moved_at TEXT
);
CREATE UNIQUE INDEX builds_commit_n ON builds (project, "commit", n);
CREATE INDEX builds_project_created_at ON builds (project, created_at);
CREATE INDEX builds_pushed_by_queued_at ON builds (pushed_by, queued_at);
CREATE INDEX builds_site ON builds (site);

CREATE TABLE drafts (
  project TEXT NOT NULL,
  branch TEXT NOT NULL,
  name TEXT NOT NULL,
  -- The person of the last close. Git says if the draft is closed now, and since when.
  closed_by TEXT REFERENCES people (id),
  PRIMARY KEY (project, branch)
);

-- The comments on the videos. An open comment has closed_at NULL.
CREATE TABLE comments (
  -- A UUID.
  id TEXT PRIMARY KEY NOT NULL,
  project TEXT NOT NULL REFERENCES projects (id),
  video TEXT NOT NULL,
  -- The sentence that the narrator said, and its place: the chapter, and the number in the chapter, from 1.
  chapter TEXT NOT NULL,
  number INTEGER NOT NULL,
  sentence TEXT NOT NULL,
  -- The commit that the person watched.
  "commit" TEXT NOT NULL,
  text TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES people (id),
  -- 'web': the person wrote it on a page. 'mcp': their agent wrote it with a tool.
  platform TEXT NOT NULL CHECK (platform IN ('web', 'mcp')),
  created_at TEXT NOT NULL,
  -- The person who closed it and why, or the commit of main of the version that closed it.
  closed_by TEXT REFERENCES people (id),
  closed_text TEXT,
  closed_in TEXT,
  closed_at TEXT,
  -- NULL for a comment that is not archived. No list shows an archived comment.
  archived_at TEXT
);
CREATE INDEX comments_open ON comments (project) WHERE closed_at IS NULL AND archived_at IS NULL;

-- The comments that each draft fixes: its publish closes them.
CREATE TABLE fixes (
  project TEXT NOT NULL,
  branch TEXT NOT NULL,
  comment TEXT NOT NULL REFERENCES comments (id),
  PRIMARY KEY (project, branch, comment)
);

-- The threads of the drafts. An open thread stops the publish of its draft.
CREATE TABLE draft_threads (
  -- A UUID.
  id TEXT PRIMARY KEY NOT NULL,
  project TEXT NOT NULL REFERENCES projects (id),
  branch TEXT NOT NULL,
  -- What its last message with `did` says. The same transaction writes the two.
  open INTEGER NOT NULL CHECK (open IN (0, 1)),
  -- NULL for a thread that is not archived. An archived thread is not open for anything.
  archived_at TEXT
);
CREATE INDEX draft_threads_draft ON draft_threads (project, branch);

-- The messages of the threads. A higher id is a newer message. The first one of a thread starts it.
CREATE TABLE draft_messages (
  id INTEGER PRIMARY KEY NOT NULL,
  thread TEXT NOT NULL REFERENCES draft_threads (id),
  person TEXT NOT NULL REFERENCES people (id),
  -- 'web': the person wrote it on a page. 'mcp': their agent wrote it with a tool.
  platform TEXT NOT NULL CHECK (platform IN ('web', 'mcp')),
  at TEXT NOT NULL,
  text TEXT NOT NULL CHECK (text <> ''),
  -- The head of the draft at that time.
  "commit" TEXT NOT NULL,
  -- 'open': it started the thread, or opened it again. 'close': it closed the thread. NULL: an answer.
  did TEXT CHECK (did IN ('open', 'close'))
);
CREATE INDEX draft_messages_thread ON draft_messages (thread);

-- The starts of the hourly limits.
CREATE TABLE starts (
  kind TEXT NOT NULL,
  person TEXT NOT NULL REFERENCES people (id),
  at INTEGER NOT NULL
);
CREATE INDEX starts_kind_person_at ON starts (kind, person, at);

-- The sign-ins and their keys. A secret, a code or a token is here only as its SHA-256, in hexadecimal: who
-- reads these tables cannot use it. Each time is in seconds since 1970-01-01 UTC.

-- What the issuer gave for one person, to one browser or to one MCP client.
CREATE TABLE sign_ins (
  -- AUTOINCREMENT: a signed link has this id, so no later sign-in can get it.
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  person TEXT NOT NULL REFERENCES people (id),
  -- The refresh token of the issuer, encrypted with a key of the client secret. The `subject` of the person is
  -- its associated data: it cannot be read in the row of another person.
  upstream BLOB NOT NULL,
  -- The last time that the issuer said yes.
  confirmed_at INTEGER NOT NULL,
  -- The SHA-256 of the cookie `aula-session`. NULL for an MCP client.
  cookie TEXT UNIQUE
);
CREATE INDEX sign_ins_confirmed_at ON sign_ins (confirmed_at);

-- The consents that gave a complete sign-in: each one gives only one.
CREATE TABLE oauth_consents (
  -- The SHA-256 of the handle of the consent page.
  id TEXT PRIMARY KEY NOT NULL,
  -- After this time, no sign-in of the consent works.
  expires_at INTEGER NOT NULL
);

-- What a person allowed to an MCP client. Its id is the id of its sign-in.
CREATE TABLE oauth_grants (
  id INTEGER PRIMARY KEY NOT NULL REFERENCES sign_ins (id) ON DELETE CASCADE,
  client TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  scope TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  -- 1 when the client used the code.
  code_used INTEGER NOT NULL DEFAULT 0,
  -- The client has 10 minutes to use the code.
  code_ends INTEGER NOT NULL
);

-- The refresh tokens of the grants, also the old ones: an old one that comes back ends its sign-in.
CREATE TABLE oauth_refresh_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  "grant" INTEGER NOT NULL REFERENCES oauth_grants (id) ON DELETE CASCADE,
  -- NULL for the newest one. The one before it works until this time, and an older one has 0.
  accepted_until INTEGER
);
CREATE INDEX oauth_refresh_tokens_grant ON oauth_refresh_tokens ("grant");

-- The access tokens of the grants.
CREATE TABLE oauth_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  "grant" INTEGER NOT NULL REFERENCES oauth_grants (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX oauth_tokens_grant ON oauth_tokens ("grant");

-- The write tokens that the tool remote gives.
CREATE TABLE git_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  sign_in INTEGER NOT NULL REFERENCES sign_ins (id) ON DELETE CASCADE,
  project TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX git_tokens_sign_in ON git_tokens (sign_in);

-- The grants of the media origin. A browser changes one for the cookie of its site, one time.
CREATE TABLE media_grants (
  id TEXT PRIMARY KEY NOT NULL,
  sign_in INTEGER NOT NULL REFERENCES sign_ins (id) ON DELETE CASCADE,
  site TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX media_grants_sign_in ON media_grants (sign_in);
