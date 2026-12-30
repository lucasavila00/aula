-- Only `installAdmins` of aula-cloud-bff.jsonc names the install admins, and the Install Admin Panel shows the last
-- sign-in of each person.

ALTER TABLE people DROP COLUMN installation_admin;

-- The last sign-in, in a browser or of an agent. NULL: it was before this column. No other row has its time: a sign-out
-- deletes the row of `sign_ins`, and each yes of the issuer changes its `confirmed_at`.
ALTER TABLE people ADD COLUMN signed_in_at TIMESTAMPTZ;

-- What the install admins did.
ALTER TABLE installation_activity RENAME TO install_activity;

-- The page Activity named the admins that a person added and removed. The person who did it, the time and the email
-- stay, as a change of a value: from off to on, or from on to off.
UPDATE install_activity SET action = jsonb_build_object(
  'kind', 'settingChanged',
  'setting', (action ->> 'email') || ' is an install admin',
  'was', CASE action ->> 'kind' WHEN 'adminAdded' THEN 'off' ELSE 'on' END,
  'became', CASE action ->> 'kind' WHEN 'adminAdded' THEN 'on' ELSE 'off' END)
WHERE action ->> 'kind' IN ('adminAdded', 'adminRemoved');
