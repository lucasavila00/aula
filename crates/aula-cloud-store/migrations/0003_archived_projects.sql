-- An admin always reads the archived projects: the page of the projects has the choice, and nobody turns it on.

ALTER TABLE people DROP COLUMN show_archived;
