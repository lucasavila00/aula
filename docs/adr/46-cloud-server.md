# ADR 46: The server of aula-cloud is one Rust process with two volumes

[`crates/aula-cloud-server`](../../crates/aula-cloud-server) is aula-cloud: one program that a company runs on its own computer.

## Decision

An install is one Docker image, one settings file, one secret and two volumes, one for each kind of backup.

| Part | What it is |
| --- | --- |
| Process | One. It serves the app and the media origin on one port, and tells them apart by the `Host` header. |
| Database | SQLite, in the volume `data`. Refer to [The migrations](#the-migrations). |
| Files | A folder in the volume `data`. A file is written under a temporary name on the same disk, then moved to its key. |
| Git | The program `/usr/bin/git` of the image, on repositories in the volume `data`. |
| OAuth server of the MCP clients | Our own code ([ADR 28](28-cloud-own-oauth-for-mcp.md)). The core of `oxide-auth` has had no release since June 2024, and the newer crates have almost no users. |
| Image | Alpine with `git`, `tini`, the static server and the built web app. The base image has a fixed digest; `git` and `tini` have a fixed minor version and take its security fixes. The server does not run as root. |

| Volume | What it has | Backup |
| --- | --- | --- |
| `data` | What a video needs to play, and its source: the database, the git repositories and the stored files | One snapshot of the volume |
| `builds` | What a build makes again: the aula programs and the work folders | None |

One backup thus has the database and the files of the same moment, and a video plays from it with no new build. The backup is large, but a file never changes: a snapshot or an incremental backup copies only the new files.

The settings `databaseFileName`, `repositoriesFolderName` and `videoFilesFolderName` are names in `data`. A reset is three new names, and the old names go back to the old data. The folder `data` stays the same, so a backup of it that is already set up continues to work.

## A file never changes

The first write of a key wins. A retry, a publish and an archive leave each stored file intact, so each link keeps its bytes.

| What names the file | Examples |
| --- | --- |
| Its bytes | The copies of the [CDN files](38-asset-host.md), and the thumbnails |
| What made it | The player of a version of aula, and the audio of a [cue in a voice](32-cloud-narration-made-once-kept-by-cue.md) |
| The build | The result and the site of a build |

[The contract of the stored data](../contracts/stored-data.md) has the keys. The server can change which result it serves without a change of a file. [The access checks](25-cloud-visibility.md) do not use the key.

### The form of a stored JSON file

The server reads the result of a build and the record of its site each time a person opens the video. A file never changes, so from aula v1 a server must read the files that each earlier 1.x release wrote.

| When | How the type of a file changes |
| --- | --- |
| Before aula v1 | Change it in place ([ADR 27](27-cloud-reset-before-v1.md)). |
| From aula v1 | Add only a field that can be absent (`Option`). No field is removed or gets another meaning. |

[The contract of the stored data](../contracts/stored-data.md#the-files) says which files and types have this rule.

## The migrations

One SQL file, `crates/aula-cloud-server/migrations/0001_tables.sql`, has all the tables. The program has the file in it, and makes the tables of a new database when it starts.

| When | How the tables change |
| --- | --- |
| Before aula v1 | Edit the file in place. Do not add a second file. Each install then needs a [reset](27-cloud-reset-before-v1.md). |
| From aula v1 | The file never changes. Each change is a new numbered file, and it goes only forward. An install upgrades from each 1.x release to each later 1.x release, and keeps all its data. |

The server does not start on a database that another text of the file made, also when only a comment is different. Its error says to write new names in the settings `databaseFileName`, `repositoriesFolderName` and `videoFilesFolderName`.

## A build is a child process

The rows of `builds` are the queue ([ADR 39](39-cloud-build-states.md)). A build runs in the server's container, with [`crates/aula-cloud-build`](../../crates/aula-cloud-build). `buildsAtOnce` builds run at the same time, and the others wait in the order of their pushes.

A stop of the server ends its builds. The next start writes `stopped` for each build that was not ended. A person retries it: there are no automatic retries.

## The speech is another server

The setting `speech` has the URL of [`phonon-native-en`](https://github.com/lucasavila00/phonon-native-en), which speaks the English voices of Phonon. It has its own repository and its own image, because it can need another computer. Its voices are English, so aula-cloud supports only English for now ([#2589](https://github.com/lucasavila00/aula/issues/2589)): the server does not start when its setting `language` is not `en`. An install has one language, and the build of a repository in another language fails before its packages are installed.

## The types of the pages

The pages and the actions of the server are Rust types in [`crates/aula-cloud-contract`](../../crates/aula-cloud-contract), the one source of both sides. `pnpm install` writes them as TypeScript, with a parser of each and the table of the paths, and the web app is made from that file.

- A change of a field in Rust gives a type error in the web app.
- A page or an action with no handler does not compile.
- The browser checks the props of each page with these parsers.

The data of [the build and play contract](../contracts/build-play.md) is not in this crate, but in [`crates/aula-contract`](../../crates/aula-contract): it is of aula, and the player and the CLI also use it.

## What the server keeps in memory

Each request reads SQLite, the files and git again. The server keeps the discovery and the keys of the issuer.

| When | What the server does |
| --- | --- |
| A sign-in starts, and the last read is less than 5 minutes old | Uses it: no request to the issuer. |
| The last read is older | Reads again. One request reads, and the others wait for its result. |
| The issuer signed a token with a key that the server does not have | Reads again, at least 5 seconds after the last read. |
| The read fails | Gives the error to each sign-in of the next 5 seconds: 503 when the issuer is down, 500 when a setting is wrong. |

At `/callback`, the server sends the code to the token endpoint of the issuer: only the issuer can say if a code is right. It asks only for a sign-in that it started, and that is not late.

A page asks the issuer at most one time each hour: [ADR 28](28-cloud-own-oauth-for-mcp.md#a-sign-in-and-its-keys) has the rule. The sign-in is a row of SQLite, and its cookie is a random value. In memory, the server has only the last sign-in of each lock for which the issuer was down, for 5 seconds.

## The CDN files

The server gives the [CDN files](../contracts/cdn.md) to anyone, and gets each one from aula's CDN.

| Key | What the server does |
| --- | --- |
| In the manifest of this version | Gets the file with one request, and keeps it. |
| Not in the manifest | Only the build of a newer aula needs it. The server gets it only while a build runs, at most 4 at a time, and does not keep it. |

## What follows

- Two server processes cannot share the volumes. A deploy stops the app for some seconds.
- A stop with `SIGTERM` lets the running requests end.
- A build gets the CDN files from the app origin, as a player does. The server must thus reach its own public URL.
- A proxy in front of the server must keep the `Host` header.
