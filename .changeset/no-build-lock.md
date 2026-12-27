---
"@beff/aula-cli": patch
---

aula-cloud: a build that runs has no lock with a time in the database. The one server that has the queue knows its builds. After a crash, the next server starts the builds again at once. Before, it waited up to 30 seconds. The tables changed: write new names in `databaseUrl` and `repositoriesFolderName`.
