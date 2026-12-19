# ADR 27: Until aula v1, an install of aula-cloud is disposable

## Decision

Until aula v1, a release of aula-cloud may need a new install. All the Cloudflare resources of an install are disposable: the D1 database, the R2 bucket, the repositories in Cloudflare Artifacts and the Worker.

| Rule | Until aula v1 |
| --- | --- |
| Compatibility | A release keeps no data of an older release working. No migrations, no upgrade code, no old formats. |
| Schema | The D1 schema is one file, `packages/aula-cloud/migrations/0001_schema.sql`. A change edits it. |
| A breaking release | The operator deletes the install's resources and deploys again, or deploys a new install with new resource names beside the old one. |
| Release notes | A changeset of a breaking release says "needs a new install" in one line. |

From aula v1, these rules end. A release then keeps the data of the release before it.

## Why

aula-cloud is young. Its records, its storage layout and its links will change shape many times before v1. Code that keeps every old shape working costs more than the data is worth, and it slows each change. Before v1, the installs hold test and demo videos, and the source of a video can be pushed again.

## Consequences

- No code checks or converts data of an older release.
- An install made before a breaking release loses its repositories, builds and links. A person pushes the repositories again.
