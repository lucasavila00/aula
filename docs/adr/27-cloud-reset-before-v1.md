# ADR 27: Before aula v1, we can reset an install of aula-cloud

Before aula v1, a release can need a reset of the install. A reset starts the server with new, empty volumes.

Change the format of a stored file or of a link in place. Before v1, code that reads old files costs more than the test data is worth. For the database, obey [the rules of the migrations](46-cloud-server.md#the-migrations).

This rule applies to the install. The shared [asset host](38-asset-host.md) is independent.
