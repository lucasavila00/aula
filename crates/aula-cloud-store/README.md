# aula-cloud-store

<!-- cargo-rdme start -->

The store of aula-cloud: the tables, the rows and the queries that the two servers of aula-cloud need, and the S3
bucket.

It is a separate crate because the two servers do not depend on each other: they share these rows and objects. A
query that only one of the two uses is in the code of that one, which can make a row of this
crate with the macros `builds`, `drafts` and `versions`.

| Module | What it has |
| --- | --- |
| `config` | What the reads of the config files of the two servers have in common |
| `shared_config` | The config of the frontend server that the git + build server needs too |
| `settings` | The settings that an install admin changes in the web app |
| `start` | Waits for Postgres and the bucket at the start of a server |
| `database` | Opens Postgres, and makes the tables |
| `bucket` | The files that never change: all that a build makes, and the files of the web app |
| `orgs` | The ids and the addresses of the organizations |
| `projects`, `people`, `records` | The rows of the projects, the builds, the drafts and the versions |
| `tasks` | The builds and the downloads: ask and retry |
| `runs` | The runs: start, stop and move to top |
| `log`, `stored` | The log of a run, its report, and the other files of a build in the bucket |
| `downloads` | The options of an MP4 file of a video, and its place in the bucket |
| `activity` | The row of an action of a person or an agent |
| `players` | The keys of the player of each aula version |

`docs/contracts/stored-data.md` says what each column and each object means.

## Change a query or a table

The files in `migrations/` make the tables: `docs/adr/46-cloud-server.md`, "The migrations", says how to
change it. The build checks each query with the data in `.sqlx/` of its crate. After a change of a query or of the
tables, write the data again, with `sqlx-cli` 0.9:

```sh
docker compose up --detach --wait postgres s3
export DATABASE_URL=postgres://aula:the-password-of-the-tests@127.0.0.1:5432/aula-cloud-queries
cd crates/aula-cloud-store
cargo sqlx database reset -y
cargo sqlx prepare
cd ../aula-cloud-bff
cargo sqlx prepare
cd ../aula-cloud-git-build
cargo sqlx prepare
```

## Tests

The tests use the Postgres and the S3 server of `compose.yaml`. Each test has a database and a bucket of its own:
`src/test_support.rs` makes them, also for the tests of `aula-cloud-bff` (the feature `test-support`).

<!-- cargo-rdme end -->
