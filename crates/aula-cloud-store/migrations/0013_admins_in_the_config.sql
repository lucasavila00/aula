-- Only `installationAdmins` of aula-cloud-bff.jsonc names the admins of the installation, and the admin panel shows the last
-- sign-in of each person.

ALTER TABLE people DROP COLUMN installation_admin;

-- The last sign-in, in a browser or of an agent. NULL: it was before this column. No other row has its time: a sign-out
-- deletes the row of `sign_ins`, and each yes of the issuer changes its `confirmed_at`.
ALTER TABLE people ADD COLUMN signed_in_at TIMESTAMPTZ;

-- The page Activity said "made ana@example.com an admin of the installation". The person who did it, the time and the email
-- stay, as a change of a value: from off to on, or from on to off.
UPDATE installation_activity SET action = jsonb_build_object(
  'kind', 'settingChanged',
  'setting', (action ->> 'email') || ' is an admin of the installation',
  'was', CASE action ->> 'kind' WHEN 'adminAdded' THEN 'off' ELSE 'on' END,
  'became', CASE action ->> 'kind' WHEN 'adminAdded' THEN 'on' ELSE 'off' END)
WHERE action ->> 'kind' IN ('adminAdded', 'adminRemoved');
