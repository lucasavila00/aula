-- The refresh token of the issuer is encrypted, and each refresh token of the app has a row. The clients
-- sign in again.
DROP TABLE oauth_tokens;
DROP TABLE oauth_grants;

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
  -- 1 when the client used the code.
  code_used INTEGER NOT NULL DEFAULT 0,
  -- The refresh token of the issuer, encrypted with a key of the client secret. `code` is its associated
  -- data: it cannot be read in another row.
  upstream BLOB NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX oauth_grants_code ON oauth_grants (code);

-- The refresh tokens of the grants, also the old ones: an old one that comes back ends its grant.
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
