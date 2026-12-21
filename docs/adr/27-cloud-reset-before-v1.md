# ADR 27: Before aula v1, we can reset an install of aula-cloud

Before aula v1, a release can need a reset of the install. A reset deletes the Worker, the D1 database, the R2 files and the repositories in Cloudflare Artifacts. Then the install is deployed again.

Change the format of an R2 file or of a link in place. Before v1, code that reads old files costs more than the test data is worth. For the D1 database, obey [ADR 42](42-cloud-forward-migrations.md).

This rule applies to the install. The shared [asset host](38-asset-host.md) is independent.
