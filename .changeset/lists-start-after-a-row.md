---
"@beff/aula-cli": patch
---

aula-cloud: a page of the builds or of the activity starts after the last row of the page before it.

**Before:** a page started at a number of rows from the start of the list. A new build moved each row, so the next page showed a row of the page before it again.

**Now:** a new row moves nothing, and these two lists show no total. The two servers read the limits of the builds from the settings file, and not from Postgres. The queue has an index, so its cost does not grow with the old builds.

The tables changed: write new names in `databaseUrl` and `repositoriesFolderName`.
