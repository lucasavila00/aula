# aula-cloud-git-build

<!-- cargo-rdme start -->

## What it is

The git + build server of aula-cloud: a program that keeps the git repositories of the projects on its disk and makes
the videos, as a git host with its own build runner. After a push, it writes the revision in the database and starts a
build. It also makes the MP4 files, and asks the speech servers for each new sentence. `docs/adr/46-cloud-server.md` has
its design.

It knows all the words of aula-cloud. An install has one copy of it, because the repositories are on one disk.

## What it refuses

- **What a person or an agent asks for directly.** The narration URL of a person looks right here, because this server makes the
  speech. But the frontend server (`aula-cloud-bff`) checks who asks, and calls this server.
- **What must work while this server is down:** a video, a list, a sign-in. They need only Postgres and the bucket.
- **An export for its own tests.** The tests of the build runner are in this crate, so the runner is private.

Its API has no page, tool, role or session.

## What it exports

Its API is its HTTP paths, on the port 8080:

| Path | Who calls it | What it does |
| --- | --- | --- |
| The calls of `aula_cloud_rules::s2s` that read git, for example `/log`, `/tree`, `/squashed` and `/file` | `aula-cloud-bff`, for the pages of the code, of the commits and of the changes | Only this server has the repositories |
| `/make-repository`, `/publish`, `/close-draft` | `aula-cloud-bff`, for a person or an agent | They change git and the rows together |
| `/make-copy`, `/remove-copy` | `aula-cloud-bff`, for an organization admin | They change the key file of a copy on GitHub or GitLab and its row together |
| `/git/<repository>.git/…` | `aula-cloud-bff`, which passes on each clone, fetch and push | `aula-cloud-git` answers it |
| `/ask-speech` | `aula-cloud-bff`, for the voices, and for a sentence of a narration URL | One server keeps each sentence, so nobody pays for it two times |
| `/narrator/<secret>/voices`, `/narrator/<secret>/speech` | The `aula` program of a build, on the same computer | A build runs the code of other people and gets no token. The secret works until the end of the build |
| `/health` | The probe of the operator | It says if the database answers |

The paths of `aula-cloud-bff` need the token and the hash of `s2s`. The other two need none.

A build, a retry and a stop are no calls: each one is a row of the database, which the queue reads. So a person can also ask
for one while this server is down.

A test of `aula-cloud-bff` uses the two servers together in one process, so the program is a small `main.rs` over a library:

| Concept | Why it is here |
| --- | --- |
| `config` | The config file. A test makes one, and compares the example with that of the other server |
| `CopyUrls` | Where GitHub and GitLab are. A test gives folders of bare repositories |
| `GitBuild`, `router`, `serve`, `serve_until` | The server, its paths, and its life from the start to a signal |
| `GitBuild::follow_git`, `follow`, `pushed`, `follow_settings`, `By`, `push_copies`, `checks`, `queue`, `cleaning`, `take_link_ids` | The parts that the server starts by itself. A test does one of them at a known moment |
| `test_support`, only with its feature | A small project, with a false npm and a false speech server |

## What it does not do

| Work | Who does it |
| --- | --- |
| Check who a person is, and what the person can do | `aula-cloud-bff` |
| Read and write a repository, and check a push | `aula-cloud-git`, a part of this server |
| Say when a person can publish a draft, and what a site changes | `aula-cloud-rules` |
| The tables, the rows of the queue and the files of the bucket | `aula-cloud-store` |
| Say what an MP4 file, a build or a retry is, and add its row | `aula-cloud-store`. Here is only the work |
| Check, draw and speak a video | The `aula` program of the version that the project pins |
| The voices of aula | `aula-narration`: `own_voices.rs` calls it |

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
new version into the drafts of other videos. `copies.rs` pushes the repository of a project to its copies on GitHub and
GitLab after each of these changes, and makes and removes their keys. `checks.rs`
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
