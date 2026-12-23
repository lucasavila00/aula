# ADR 46: The server of aula-cloud is one Rust process with two volumes

[`crates/aula-cloud-server`](../../crates/aula-cloud-server) is aula-cloud: one program that a company runs on its own computer.

## Decision

An install is one Docker image, one settings file, one secret and two volumes, one for each kind of backup.

| Part                            | What it is                                                                                                                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Process                         | One. It serves the app and the media origin on one port, and tells them apart by the `Host` header.                                                                                                              |
| Database                        | SQLite, in the volume `data`. Refer to [The migrations](#the-migrations).                                                                                                                                        |
| Files                           | A folder of the volume `builds`. A file is written under a temporary name, then moved to its key.                                                                                                                |
| Git                             | The program `/usr/bin/git` of the image, on repositories in the volume `data`.                                                                                                                                   |
| OAuth server of the MCP clients | Our own code ([ADR 28](28-cloud-own-oauth-for-mcp.md)). The core of `oxide-auth` has had no release since June 2024, and the newer crates have almost no users.                                                  |
| Image                           | Alpine with `git`, `tini`, the static server and the built web app. The base image has a fixed digest; `git` and `tini` have a fixed minor version and take its security fixes. The server does not run as root. |

| Volume   | What it has                                                         | Backup                     |
| -------- | ------------------------------------------------------------------- | -------------------------- |
| `data`   | What nobody can make again: the database and the git repositories   | One snapshot of the volume |
| `builds` | What a build can make again: the stored files and the aula programs | None                       |

## A file never changes

The first write of a key wins. A retry, a publish and an archive leave each stored file intact, so each link keeps its bytes.

| What names the file | Examples                                                                                                          |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Its bytes           | The copies of the [CDN files](38-asset-host.md), and the thumbnails                                               |
| What made it        | The player of a version of aula, and the audio of a [cue in a voice](32-cloud-narration-made-once-kept-by-cue.md) |
| The build           | The result and the site of a build                                                                                |

[The contract of the stored data](../contracts/stored-data.md) has the keys. The server can change which result it serves without a change of a file. [The access checks](25-cloud-visibility.md) do not use the key.

## The migrations

A migration is a numbered SQL file in `crates/aula-cloud-server/migrations/`. The program has the files in it, and applies the new ones when it starts, before it answers a request.

1. A change of the tables is a new file. A released file never changes: the server does not start on a database that has another text of that file.
2. A migration goes only forward. To undo a change, write a new migration.
3. From v1, an install upgrades from each 1.x release to each later 1.x release, and keeps all its data.

## A build is a child process

The rows of `builds` are the queue ([ADR 39](39-cloud-build-states.md)). A build runs in the server's container, with [`crates/aula-cloud-build`](../../crates/aula-cloud-build). `buildsAtOnce` builds run at the same time, and the others wait in the order of their pushes.

A stop of the server ends its builds. The next start writes `stopped` for each build that was not ended. A person retries it: there are no automatic retries.

## The speech is another server

The setting `speech` has the URL of [`crates/phonon-native-en`](../../crates/phonon-native-en), which speaks the cloud voices of Phonon. It is not in the image, because it can need another computer. Its voices are English, so aula-cloud supports only English for now ([#2589](https://github.com/lucasavila00/aula/issues/2589)): the server does not start when its setting `language` is not `en`. An install has one language, and the build of a repository in another language fails before its packages are installed.

## The types of the pages

The pages and the actions of the server are Rust types in [`crates/aula-cloud-contract`](../../crates/aula-cloud-contract), the one source of both sides. `pnpm install` writes them as TypeScript, with a parser of each and the table of the paths, and the web app is made from that file.

- A change of a field in Rust gives a type error in the web app.
- A page or an action with no handler does not compile.
- The browser checks the props of each page with these parsers.

The data of [the build and play contract](../contracts/build-play.md) is not in this crate: the player and the CLI also read it.

## No caches

Each request reads SQLite, the files and git. A sign-in reads the discovery and the keys of the issuer again.

A request must thus not need the issuer. The session is a row of SQLite, and its cookie is a random id. The row ends when the access token of the issuer ends: the person then signs in again.

## What follows

- Two server processes cannot share the volumes. A deploy stops the app for some seconds.
- A stop with `SIGTERM` lets the running requests end.
- A build gets the CDN files from the app origin, as a player does. The server must thus reach its own public URL.
- A proxy in front of the server must keep the `Host` header.
