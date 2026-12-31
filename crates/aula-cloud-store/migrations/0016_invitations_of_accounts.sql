-- An invitation is only for an email that no account has: docs/adr/65-the-roles-in-an-organization.md. An account could get an
-- invited email from the issuer between two sign-ins, and the invitation stayed.

-- The newest account with the email becomes a member, as with a new invitation. A member keeps their role.
WITH taken AS (
  DELETE FROM invitations WHERE EXISTS (SELECT FROM people WHERE people.email = invitations.email) RETURNING *
)
INSERT INTO members (org, person, role, role_by, role_at)
SELECT org, (SELECT id FROM people WHERE people.email = taken.email ORDER BY created_at DESC LIMIT 1), role, invited_by, invited_at
FROM taken
ON CONFLICT DO NOTHING;
