-- The registration of an MCP client is sealed in its id, and a sign-in that is not complete is sealed in the
-- page and in the cookie of its browser. The clients register and sign in again.
DROP TABLE oauth_clients;
DROP TABLE oauth_requests;
DELETE FROM oauth_grants;

-- The consents that gave a complete sign-in: each one gives only one.
CREATE TABLE oauth_consents (
  -- The SHA-256 of the handle of the consent page.
  id TEXT PRIMARY KEY NOT NULL,
  -- After this time, no sign-in of the consent works.
  expires_at INTEGER NOT NULL
);
