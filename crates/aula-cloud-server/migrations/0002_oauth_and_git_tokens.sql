-- The OAuth server of the MCP clients, and the tokens of git.
-- A secret, a code or a token is here only as its SHA-256, in hexadecimal: who reads these tables
-- cannot use it. Each `expires_at` is in seconds since 1970-01-01 UTC.

-- The registered MCP clients.
CREATE TABLE oauth_clients (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT,
  -- A JSON list.
  redirect_uris TEXT NOT NULL,
  -- NULL when the registration named none: the client can then send its secret in the two ways.
  auth_method TEXT,
  -- NULL for a public client.
  secret TEXT,
  expires_at INTEGER NOT NULL
);

-- The sign-ins of the MCP clients that run: from the consent page to the issuer and back.
CREATE TABLE oauth_requests (
  id TEXT PRIMARY KEY NOT NULL,
  -- The cookie of the browser that started it.
  browser TEXT NOT NULL,
  client TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  scope TEXT NOT NULL,
  state TEXT NOT NULL,
  code_challenge TEXT,
  -- The PKCE verifier of the sign-in at the issuer. NULL while the person reads the consent page.
  verifier TEXT,
  expires_at INTEGER NOT NULL
);

-- What the persons allowed. Before the client uses the code, a grant lasts 10 minutes; then 30 days.
CREATE TABLE oauth_grants (
  id INTEGER PRIMARY KEY NOT NULL,
  client TEXT NOT NULL,
  -- The person, at the issuer.
  subject TEXT NOT NULL,
  -- The email of the person, or the subject when the issuer gives no email.
  "user" TEXT NOT NULL,
  name TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  scope TEXT NOT NULL,
  code_challenge TEXT,
  code TEXT NOT NULL,
  -- NULL until the client uses the code.
  refresh TEXT,
  -- The refresh token before it: a client that lost the answer of a refresh sends it again.
  previous_refresh TEXT,
  -- The refresh token of the issuer, as it is. It works only with the secret of the client of the app.
  upstream TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX oauth_grants_code ON oauth_grants (code);
CREATE INDEX oauth_grants_refresh ON oauth_grants (refresh);
CREATE INDEX oauth_grants_previous_refresh ON oauth_grants (previous_refresh);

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
  repository TEXT NOT NULL,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
