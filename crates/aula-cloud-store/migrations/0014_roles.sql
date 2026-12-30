-- Each member has one of four roles, and each organization has an owner. docs/adr/65-the-roles-in-an-organization.md says what
-- a role can do.

ALTER TABLE members DROP CONSTRAINT members_level_check;
ALTER TABLE members ALTER COLUMN level DROP DEFAULT;
ALTER TABLE members RENAME COLUMN level TO role;
-- Who set the role. NULL: nobody changed the first one.
ALTER TABLE members RENAME COLUMN level_by TO role_by;
ALTER TABLE members RENAME COLUMN level_at TO role_at;
UPDATE members SET role = 'writer' WHERE role = 'write';
ALTER TABLE members ADD CONSTRAINT members_role CHECK (role IN ('reader', 'writer', 'admin', 'owner'));

-- The owner is the person who made the organization: an admin whose role nobody set. If there is none, an admin, and then a
-- member. Of more than one, the person with the oldest account.
UPDATE members SET role = 'owner'
FROM (
  SELECT DISTINCT ON (org) org, person FROM members JOIN people ON people.id = person
  ORDER BY org, (role = 'admin' AND role_by IS NULL) DESC, (role = 'admin') DESC, created_at, id
) owners
WHERE members.org = owners.org AND members.person = owners.person;
-- An organization has one owner.
CREATE UNIQUE INDEX members_owner ON members (org) WHERE role = 'owner';

-- The role of each person who signs in and is not a member. NULL: nobody joins in this way.
ALTER TABLE orgs ADD COLUMN auto_join TEXT CHECK (auto_join IN ('reader', 'writer', 'admin'));
UPDATE orgs SET auto_join = 'writer' FROM settings WHERE auto_join_org = orgs.id;

-- Whether `auto_join` of the organizations works.
ALTER TABLE settings ADD COLUMN can_auto_join BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE settings SET can_auto_join = auto_join_org IS NOT NULL;
ALTER TABLE settings ALTER COLUMN can_auto_join DROP DEFAULT;
ALTER TABLE settings DROP COLUMN auto_join_org;
