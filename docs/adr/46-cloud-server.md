# ADR 46: The server of aula-cloud is one Rust process with Postgres, an S3 bucket and two volumes

[`crates/aula-cloud-server`](../../crates/aula-cloud-server) is aula-cloud: one program that a company runs on its own computer.

## Decision

An install is one Docker image, one Postgres, one S3 bucket, one settings file, three secrets and two volumes.

| Part | What it is |
| --- | --- |
| Process | One. It serves the app and the media origin on one port, and tells them apart by the `Host` header. |
| Database | Postgres 18, a server of its own. Refer to [The migrations](#the-migrations) and [Two changes at the same time](#two-changes-at-the-same-time). |
| Files of the viewers | An S3 bucket, with `aws-sdk-s3`, the client of AWS. Refer to [The files of the viewers](#the-files-of-the-viewers). |
| Files of the builds | A folder of the volume `builds`. A file is written under a temporary name, then moved to its key. |
| Git | The program `/usr/bin/git` of the image, on repositories in the volume `data`. |
| OAuth server of the MCP clients | Our own code ([ADR 28](28-cloud-own-oauth-for-mcp.md)). The core of `oxide-auth` has had no release since June 2024, and the newer crates have almost no users. |
| Image | Alpine with `git`, `tini`, the static server and the built web app. The base image has a fixed digest; `git` and `tini` have a fixed minor version and take its security fixes. The server does not run as root. |

| Place | What it has | Backup |
| --- | --- | --- |
| Postgres | What nobody can make again: the rows | A dump, made at the same time as the backup of `data` |
| `data` | What nobody can make again: the git repositories | One snapshot of the volume |
| The bucket | What a build can make again: the files that the viewers load | None |
| `builds` | What a build can make again: the results, the speech and the aula programs | None |

### The built videos have no backup

A build is cheap and fast: that is a goal of aula. The source of each video is in the git repository, in `data`, and a build makes the video again from it. So the bucket and `builds` normally have no backup. When their files are lost, no video plays until a person clicks **Retry** on its build. This is on purpose: do not move the built videos to `data`, and do not ask for a backup of the bucket or of `builds`.

## The files of the viewers

An object of the bucket is only bytes, and its name is the hash of the bytes. The rows of `site_videos` say which files a video has ([the contract](../contracts/stored-data.md#site_videos)).

| When | What the server does |
| --- | --- |
| A build ends | It sends each file that the bucket does not have. Then one transaction writes the rows of the site and ends the build as `passed`. |
| A viewer asks for a file | It checks the access and reads the row with one query. Then it sends the answer of S3 as a stream, with the range that the viewer asked for. |
| S3 fails | The build stops, or the request gets an error. The server does not try again, and has no copy of the file. |

The server does not make the bucket: it does not start when the bucket is not there.

## A file never changes

The first write of a key wins. A retry, a publish and an archive leave each stored file intact, so each link keeps its bytes.

The one file that grows is [the log of a build](../contracts/stored-data.md#the-log-of-a-build). The server only adds lines to it, and only while the build runs.

| What names the file | Examples |
| --- | --- |
| Its bytes | The files of a video, its picture, and the copies of the [CDN files](38-asset-host.md) |
| What made it | The player of a version of aula, and the speech of a [sentence by a voice](32-the-host-makes-the-speech-once.md) |
| The build | The result and the log of a build |

[The contract of the stored data](../contracts/stored-data.md) has the keys. The server can change which result it serves without a change of a file. [The access checks](25-cloud-visibility.md) do not use the key.

### The form of a stored JSON file

The server reads the result of a build each time a person opens the page of the video. A file never changes, so from aula v1 a server must read the files that each earlier 1.x release wrote.

| When | How the type of a file changes |
| --- | --- |
| Before aula v1 | Change it in place ([ADR 27](27-cloud-reset-before-v1.md)). |
| From aula v1 | Add only a field that can be absent (`Option`). No field is removed or gets another meaning. |

[The contract of the stored data](../contracts/stored-data.md#the-files) says which files and types have this rule.

## The migrations

One SQL file, `crates/aula-cloud-server/migrations/0001_tables.sql`, has all the tables. The program has the file in it. When it starts, it makes the database when Postgres does not have it, and the tables of a new database.

| When | How the tables change |
| --- | --- |
| Before aula v1 | Edit the file in place. Do not add a second file. Each install then needs a [reset](27-cloud-reset-before-v1.md). |
| From aula v1 | The file never changes. Each change is a new numbered file, and it goes only forward. An install upgrades from each 1.x release to each later 1.x release, and keeps all its data. |

The server does not start on a database that another text of the file made, also when only a comment is different. Its error says to write new names in the settings `database` and `repositoriesFolderName`, and to empty `builds`. The folder `data` stays the same, so a backup of it that is already set up continues to work.

## Two changes at the same time

Postgres runs the writes of two requests at the same time. The code is made for the usual case, where nothing else writes. When two changes meet, one of them fails:

| Order | What protects the data | What the second change gets |
| --- | --- | --- |
| 1 | A unique index, and one transaction | The transaction keeps nothing. The answer is 409, "try again". One place in the server makes it from the error of Postgres. |
| 2 | One statement with its condition in `WHERE` | It changes no row: another change was first. |
| 3 | `SELECT … FOR UPDATE` of one row, only where the first two cannot do it: a count for a limit, a refresh token | It waits, then sees what the first one wrote. |

The server never does a change again by itself.

## A build is in the server, and its programs are child processes

The rows of `builds` are the queue ([ADR 39](39-cloud-build-states.md)). A build runs in the server's container, with [`crates/aula-cloud-build`](../../crates/aula-cloud-build). `buildsAtOnce` builds run at the same time, and the others wait in the order of their pushes.

Each step that can run for long is a program (`git` or aula) in a process group of its own, so the server can kill it. A process for each build would need a second writer of the database and of the files, and could not live longer than the container.

A stop of the server ends its builds. After their locks expire, the next server ends them as `stopped` and makes each one again, one time ([ADR 39](39-cloud-build-states.md#the-lock)). A build that waits keeps its place.

## The speech is another server

The setting `speech` has the URL of [`phonon-native-en`](https://github.com/lucasavila00/phonon-native-en), which speaks the English voices of Phonon. It has its own repository and its own image, because it can need another computer. Its voices are English, so aula-cloud supports only English for now ([#2589](https://github.com/lucasavila00/aula/issues/2589)): the server does not start when its setting `language` is not `en`. An install has one language, and the build of a repository in another language fails before its packages are installed.

## The types of the pages

The pages and the actions of the server are Rust types in [`crates/aula-cloud-contract`](../../crates/aula-cloud-contract), the one source of both sides. `pnpm install` writes them as TypeScript, with a parser of each and the table of the paths, and the web app is made from that file.

Each other path of the server is in the same table ([`routes.rs`](../../crates/aula-cloud-contract/src/routes.rs)): its host, its methods and who can ask. The match, the guard and each link come from it.

- A change of a field in Rust gives a type error in the web app.
- A page or an action with no handler does not compile.
- The browser checks the props of each page with these parsers.

The data of [the build and play contract](../contracts/build-play.md) is not in this crate, but in [`crates/aula-contract`](../../crates/aula-contract): it is of aula, and the player and the CLI also use it.

## What the server keeps in memory

Each request reads Postgres again, and the bucket, the files and git when it needs them. The lists of the projects, the drafts and the builds, and each page for anyone, read no git: Postgres has a row for each [draft and version](../contracts/stored-data.md#drafts). The server keeps the discovery and the keys of the issuer.

| When | What the server does |
| --- | --- |
| A sign-in starts, and the last read is less than 5 minutes old | Uses it: no request to the issuer. |
| The last read is older | Reads again. One request reads, and the others wait for its result. |
| The issuer signed a token with a key that the server does not have | Reads again, at least 5 seconds after the last read. |
| The read fails | Gives the error to each sign-in of the next 5 seconds: 503 when the issuer is down, 500 when a setting is wrong. |

At `/callback`, the server sends the code to the token endpoint of the issuer: only the issuer can say if a code is right. It asks only for a sign-in that it started, and that is not late.

A page asks the issuer at most one time each hour: [ADR 28](28-cloud-own-oauth-for-mcp.md#a-sign-in-and-its-keys) has the rule. The sign-in is a row of the database, and its cookie is a random value. In memory, the server has only the last sign-in of each lock for which the issuer was down, for 5 seconds.

## The CDN files

The server gives the [CDN files](../contracts/cdn.md) to anyone, and gets each one from aula's CDN.

| Key | What the server does |
| --- | --- |
| In the manifest of this version | Gets the file with one request, and keeps it. |
| Not in the manifest | Answers 404, with no request to aula's CDN. |

## What follows

- Two server processes cannot share the volumes. The server takes a lock on the file `aula-cloud.lock` in `data` before it opens the database, and the lock refuses a second server on the same computer. A deploy stops the app for some seconds.
- A stop with `SIGTERM` lets the running requests end. It ends the running builds too, and the next server starts them again ([ADR 39](39-cloud-build-states.md#the-stop-of-a-build)). A narration makes the stop 20 seconds longer at most.
- A build gets the CDN files from the app origin, as a player does. The server must thus reach its own public URL.
- A proxy in front of the server must keep the `Host` header.
