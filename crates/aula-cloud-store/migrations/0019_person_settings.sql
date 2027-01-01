-- The settings of each person: one row for each row of `people`. The first sign-in makes it.
CREATE TABLE person_settings (
  person TEXT PRIMARY KEY REFERENCES people (id),
  -- The language of the controls of the player.
  language TEXT NOT NULL CHECK (language IN ('en', 'pt-BR', 'es')),
  -- Whether the web app shows git, the builds and the runs.
  code_mode BOOLEAN NOT NULL DEFAULT FALSE
);
INSERT INTO person_settings (person, language, code_mode) SELECT id, 'en', code_mode FROM people;
ALTER TABLE people DROP COLUMN code_mode;
