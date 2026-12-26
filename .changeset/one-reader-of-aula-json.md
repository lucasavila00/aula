---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The CLI and aula-cloud read `aula.json` with one function. The error `bad-aula-json` gives the name of the field, its line and column, and all the fields that the file can have. The error of an unknown field has no exact line.

A build on an aula-cloud server loads the voices and the music from the address of that server, and not from the `cloud` of the commit. An old commit builds after a change of the host name of the server.

The build of a repository with no `package-lock.json` says to run `npm install` and commit the file.
