---
"@beff/aula-cli": patch
---

aula-cloud: the database is Postgres 18 in place of a SQLite file. The setting `databaseUrl` has its URL with no password, in place of `databaseFileName`, and the environment variable `DATABASE_PASSWORD` has the password. An install runs one more container, and starts with no data. A backup is now two parts: a `pg_dump`, and the volume `data` with the git repositories.
