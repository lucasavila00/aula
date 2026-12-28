---
"@beff/aula-cli": patch
---

At its start, each server of aula-cloud waits for Postgres and the bucket, for 5 minutes at most. The log says what it waits for and why.

**Before:** a server stopped at the first try that failed.

**Now:** it tries again each 2 seconds. When the database does not exist and its user cannot make it, the log says which database to make and which user must own it. A wrong password or a wrong access key still stops the server at once.
