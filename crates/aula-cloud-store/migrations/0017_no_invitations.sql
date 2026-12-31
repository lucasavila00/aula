-- An organization admin adds a person who signed in one time or more. There are no invitations.

DROP TABLE invitations;

-- An invitation of a person who joined is an added person. The others go away: those that an admin cancelled, and those of
-- people who never joined. An email that a later row cancels had no account at that time.
DELETE FROM activity AS invited WHERE action ->> 'kind' = 'personInvited' AND (
  EXISTS (
    SELECT FROM activity AS cancelled WHERE cancelled.org = invited.org AND cancelled.id > invited.id
      AND cancelled.action ->> 'kind' = 'invitationCancelled' AND cancelled.action ->> 'email' = invited.action ->> 'email')
  OR NOT EXISTS (
    SELECT FROM people WHERE email = invited.action ->> 'email' AND (
      EXISTS (SELECT FROM members WHERE org = invited.org AND person = people.id)
      OR EXISTS (SELECT FROM left_members WHERE org = invited.org AND person = people.id))));
DELETE FROM activity WHERE action ->> 'kind' = 'invitationCancelled';
UPDATE activity SET action = jsonb_set(action, '{kind}', '"memberAdded"') WHERE action ->> 'kind' = 'personInvited';
