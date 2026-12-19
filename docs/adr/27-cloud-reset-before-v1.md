# ADR 27: Until aula v1, an install of aula-cloud is disposable

## Decision

Until aula v1, only we use aula-cloud, and every Cloudflare resource of an install is disposable: the D1 database, the R2 bucket, the repositories in Cloudflare Artifacts and the Worker. A release keeps no data of an older release working: no migrations, no upgrade code, no old formats. When a release breaks an install, we delete it and deploy again.

From aula v1, a release keeps the data of the release before it.

## Why

aula-cloud is young, and its data will change shape many times before v1. Code that keeps old shapes working costs more than test videos are worth.
