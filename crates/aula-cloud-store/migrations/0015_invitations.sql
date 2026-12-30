-- People invite, remove and leave in their organization. docs/adr/65-the-roles-in-an-organization.md says who can do it.

-- An email that becomes a member at the next sign-in with it. The row goes away then.
CREATE TABLE invitations (
  org TEXT NOT NULL REFERENCES orgs (id),
  -- In lower case, as that of `people`.
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('reader', 'writer', 'admin')),
  invited_by TEXT NOT NULL REFERENCES people (id),
  invited_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (org, email)
);
-- A sign-in finds its invitations by the email.
CREATE INDEX invitations_email ON invitations (email);

-- Who left an organization, or was removed, one time or more. `auto_join` of the organization does not add them again.
CREATE TABLE left_members (
  org TEXT NOT NULL REFERENCES orgs (id),
  person TEXT NOT NULL REFERENCES people (id),
  PRIMARY KEY (org, person)
);
