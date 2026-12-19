# ADR 27: Until aula v1, a release of aula-cloud may reset its D1 database

## Decision

Until aula v1, the D1 database of aula-cloud (`aula-cloud`) is disposable. A release may change its schema in any way, and a deploy may delete all its tables and make them again.

| Rule | Until aula v1 |
| --- | --- |
| Migrations | One file, `packages/aula-cloud/migrations/0001_schema.sql`. A schema change edits it; there is no `0002`. |
| A deploy with a new schema | Drops every table of the app and runs `0001` again. |
| Data in D1 | Only data that the app can lose: build history, deploy history, other records. |
| Data that must survive | Not in D1. Git (Cloudflare Artifacts) keeps the repositories, and R2 keeps the sites and the hosted files. A reset never touches them. |
| Release notes | A changeset that resets D1 says so in one line. |

`deploy` knows the schema changed from a hash of `0001_schema.sql` that it stores in D1. When the hash differs, it resets.

From aula v1, these rules end. A schema change is then a new migration that keeps the data, and no deploy deletes a table.

## Why

aula-cloud is young, and its records (builds, deploys, their connections) will change shape many times before v1. Migrations that keep every old shape cost more than the data is worth. The data that matters is already in git and R2, which no reset touches.

## Consequences

- Code that reads D1 accepts an empty database: no record means none yet.
- After a reset, the app shows no build or deploy history until the next push or publish.
- A test checks that a deploy with a changed `0001` leaves an empty, working database.
