-- Each key points to its sign-in. The persons and the clients sign in again.
DROP TABLE sessions;
DROP TABLE git_tokens;
DROP TABLE media_grants;
-- The cascade empties oauth_tokens and oauth_refresh_tokens, which do not change.
DELETE FROM oauth_grants;
DROP TABLE oauth_grants;

-- What the issuer gave for one person, to one browser or to one MCP client. Each time is in seconds since
-- 1970-01-01 UTC.
CREATE TABLE sign_ins (
  -- AUTOINCREMENT: a signed link has this id, so no later sign-in can get it.
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  -- The person, at the issuer.
  subject TEXT NOT NULL,
  -- The email of the person, or the subject when the issuer gives no email.
  "user" TEXT NOT NULL,
  email TEXT,
  name TEXT NOT NULL,
  -- The refresh token of the issuer, encrypted with a key of the client secret. `subject` is its associated
  -- data: it cannot be read in the row of another person.
  upstream BLOB NOT NULL,
  -- The last time that the issuer said yes.
  confirmed_at INTEGER NOT NULL,
  -- The SHA-256 of the cookie `aula-session`, in hexadecimal. NULL for an MCP client.
  cookie TEXT UNIQUE
);
CREATE INDEX sign_ins_confirmed_at ON sign_ins (confirmed_at);

-- What a person allowed to an MCP client. Its id is the id of its sign-in.
CREATE TABLE oauth_grants (
  id INTEGER PRIMARY KEY NOT NULL REFERENCES sign_ins (id) ON DELETE CASCADE,
  client TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  scope TEXT NOT NULL,
  code_challenge TEXT,
  code TEXT NOT NULL UNIQUE,
  -- 1 when the client used the code.
  code_used INTEGER NOT NULL DEFAULT 0,
  -- The client has 10 minutes to use the code.
  code_ends INTEGER NOT NULL
);

-- The write tokens that the tool remote gives.
CREATE TABLE git_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  sign_in INTEGER NOT NULL REFERENCES sign_ins (id) ON DELETE CASCADE,
  repository TEXT NOT NULL,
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
