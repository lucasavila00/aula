---
"@beff/aula-cli": patch
---

aula-cloud: the log of a build that ended is a file in the bucket, and its rows leave Postgres. Before, Postgres kept up to 1 MB for each build with no end. A database table changed: start the servers with no data.
