-- The grants of the media origin. A browser changes one for the cookie of its site, one time.
CREATE TABLE media_grants (
  -- The SHA-256 of the grant, in hexadecimal: who reads this table cannot use it.
  id TEXT PRIMARY KEY NOT NULL,
  -- The id of the site.
  site TEXT NOT NULL,
  -- In seconds since 1970-01-01 UTC.
  expires_at INTEGER NOT NULL
);
