# aula-cloud-git-build

<!-- cargo-rdme start -->

The git + build server of aula-cloud: the git repositories, what comes after a push, the queue, and the steps of a
build and of a download. `docs/adr/46-cloud-server.md` has its design.

It is a separate crate because an install has one copy of it, with a volume, and more than one copy of the frontend
server (`crates/aula-cloud-bff`). The two share the rows and the bucket (`crates/aula-cloud-store`). It answers only
the frontend server, with the calls of `crates/aula-cloud-s2s-contract`: a browser, a git client and an agent never
reach it. The library is only for the tests of the frontend server, which start it.

## Run it

`aula-cloud-git-build <settings file>`, with the password of the database in `DATABASE_PASSWORD`, and the access key
of the bucket in `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. `crates/aula-cloud-store/example/aula-cloud.jsonc`
has each setting: the two servers read the same file. It listens on the port 8080. It ships only as a Docker image: `pnpm build:cloud-images`.

The image has the `ffmpeg` of Alpine Linux for the MP4 files: a separate program with the license GPL 3.
`docs/cloud/install.md` has the links to its source and to the text of its license.

## The two volumes

`data` has what nobody can make again: back it up with the database. `builds` has what a build can make again: it
needs no backup. `databaseUrl` and `repositoriesFolderName` are settings: with new names, the server starts with no data,
and the old data stays.

| Volume | Path | What it is |
| --- | --- | --- |
| `data` | `<repositoriesFolderName>/<id>.git` | The git repository of each project. |
| `data` | `aula-cloud.lock` | An empty file. The server that runs has its lock: a second one does not start. |
| `builds` | `cache/` | The asset cache of all builds: the CDN files, which stay, and the speech of each sentence, its times, and the check, the drawing and the final sound of each chapter, and the parts of the MP4 files, which the server cleans (`docs/contracts/stored-data.md`). |
| `builds` | `sounds/<hash>.wav` | The sound of each sentence of the speech server: with a provider that you pay, this is what costs money. |
| `builds` | `programs/aula-<version>/` | The aula program of each version that a project pins, with its TypeScript. |
| `builds` | `tmp/` | The work folder of each run. |

## The code

`s2s.rs` answers the frontend server. `project_git.rs` reads git. `follow` of `pushes.rs` does what follows a branch
that moved, and `copy_from_git` of `drafts.rs` writes its rows: `versions.rs` has those of `main`. `checks.rs`
compares git with the rows at the start and then each minute, and calls `follow` for what is different. `cleaning.rs`
cleans the results in `cache/` every 10 minutes (`crates/cached-dag`). `queue.rs`
starts the runs that wait: it reads the rows each second. `tasks.rs` gives the work to the code of the kind. `making.rs`
makes the site of a build, and `sites.rs` puts its new files in the bucket. `downloading.rs` makes the MP4 file of a
download. `speech.rs` is the speech server of the builds and of the narration URLs: it asks the one of
`speechServerUrl` only for a new sentence, and `turns.rs` lets only `speechRequestsAtOnce` of them ask at the same time.

## Change a query

`src/log.rs` and the other modules of `crates/aula-cloud-store` have the queries that the two servers need, and this
crate has its own ones. The README of `crates/aula-cloud-store` says how to write the data of the queries again.

## Tests

The tests are in `crates/aula-cloud-bff`: they start the two servers, and use an install as a person and an agent do.

<!-- cargo-rdme end -->
