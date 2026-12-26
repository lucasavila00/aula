---
"@beff/aula-cli": patch
---

aula-cloud: the tables have more references and checks, so Postgres refuses a row that does not agree with the others, for example a build with the site of another project. `activity.action` is JSONB, and `activity` has the column `project`. A build stops with an error when the title of a video has the character NUL.
