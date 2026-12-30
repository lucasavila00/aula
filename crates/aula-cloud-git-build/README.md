# aula-cloud-git-build

<!-- cargo-rdme start -->

The git + build server of aula-cloud: the git repositories, what comes after a push, the queue, and the steps of a
build and of a download. `docs/adr/46-cloud-server.md` has its design.

It is a separate crate because an install has one copy of it, with a volume, and more than one copy of the frontend
server (`crates/aula-cloud-bff`). The two share the rows and the bucket (`crates/aula-cloud-store`). It answers only
the frontend server, with the calls of `aula_cloud_values::s2s`: a browser, a git client and an agent never
reach it. The library is only for the tests of the frontend server, which start it.

## Run it

`aula-cloud-git-build <config file>`, with the password of the database in `DATABASE_PASSWORD`, and the access key
of the bucket in `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. `example/aula-cloud-git-build.jsonc`
has each value. It listens on the port 8080. It ships only as a Docker image: `pnpm build:cloud-images`.

The image has the `ffmpeg` of Alpine Linux for the MP4 files: a separate program with the license GPL 3.
`docs/cloud/install.md` has the links to its source and to the text of its license.

## The two volumes

`data` has what nobody can make again: back it up with the database. `builds` has what a build can make again: it
needs no backup. `databaseUrl` and `repositoriesFolderName` are in the config file: with new names, the server starts with no data,
and the old data stays.

[`docs/contracts/stored-data.md`](../../docs/contracts/stored-data.md#the-places) has each folder of the two.

## The code

`s2s.rs` answers the frontend server. `project_git.rs` reads git. `follow` of `pushes.rs` does what follows a branch
that moved, and `copy_from_git` of `drafts.rs` writes its rows: `versions.rs` has those of `main`. `merging.rs` merges a
new version into the drafts of other videos. `checks.rs`
compares git with the rows at the start and then each minute, and calls `follow` for what is different. `cleaning.rs`
cleans the results in `cache/` every 10 minutes (`crates/cached-dag`). `queue.rs`
compares the rows of the runs with the tasks of the server each second, and does what is missing. `running.rs` has the
work of one run, and the one function that writes its end. `tasks.rs` gives the work to the code of the kind. `making.rs`
makes the site of a build with `runner.rs`, which has no database and no queue, and `sites.rs` puts its new files in the bucket. `downloading.rs` makes the MP4 file of a
download. `speech.rs` is the speech server of the builds and of the narration URLs: it asks those of
`speechServers` only for a new sentence, and `turns.rs` lets only `speechRequestsAtOnce` of them ask at the same time.
`own_voices.rs` speaks the voices of aula for them.

## Change a query

`src/log.rs` and the other modules of `crates/aula-cloud-store` have the queries that the two servers need, and this
crate has its own ones. The README of `crates/aula-cloud-store` says how to write the data of the queries again.

## Tests

The tests of a server are in `crates/aula-cloud-bff`: they start the two servers, and use an install as a person and an
agent do. `src/runner/tests.rs` tests a build with no server. The feature `test-support` gives
those of the frontend server the fake servers of `src/test_support.rs`. It starts `target/aula`: run `pnpm build:aula` first.

<!-- cargo-rdme end -->
