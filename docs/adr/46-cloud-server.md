# ADR 46: aula-cloud is two Rust servers with Postgres, an S3 bucket and two volumes

aula-cloud is two programs that a company runs on its own computers: the frontend server and the git + build server.

## Decision

| | The frontend server | The git + build server |
| --- | --- | --- |
| Crate and image | [`aula-cloud-bff`](../../crates/aula-cloud-bff) | [`aula-cloud-git-build`](../../crates/aula-cloud-git-build) |
| What it has | The web app, the sign-in, MCP, the videos, the comments, and the check of each git token | The git repositories, the queue and the builds |
| Who reaches it | Browsers, git and agents, at [one host name](25-cloud-visibility.md#one-origin) | Only the frontend server |
| Copies | One or more | One |
| Volumes | None | `data` and `builds` |
| Its port | 8787 | 8080 |

A push of git and a build need a disk, and one process that has it. The lists and the published videos need only Postgres and the bucket. So a deploy or a second copy of the frontend server stops no video and no page.

| Part | What it is |
| --- | --- |
| Database | Postgres 18, a server of its own. The two servers read and write its rows. Refer to [The migrations](#the-migrations) and [Two changes at the same time](#two-changes-at-the-same-time). |
| Files of the viewers | An S3 bucket, with `aws-sdk-s3`, the client of AWS. The git + build server writes the files of a build, and the frontend server serves them. Refer to [The files of the viewers](#the-files-of-the-viewers). |
| Files of the builds | A folder of the volume `builds`. A file is written under a temporary name, then moved to its key. |
| Git | The program `/usr/bin/git` of the image, on repositories in the volume `data`. |
| OAuth server of the MCP clients | Our own code ([ADR 28](28-cloud-own-oauth-for-mcp.md)). The core of `oxide-auth` has had no release since June 2024, and the newer crates have almost no users. |
| Images | Alpine with `tini` and a static program. The image of the frontend server also has the built web app, and that of the git + build server has `git`. The base image has a fixed digest; `git` and `tini` have a fixed minor version and take its security fixes. No server runs as root. |

Neither program depends on the other. They share two libraries: [`aula-cloud-store`](../../crates/aula-cloud-store) has the tables, the rows and the bucket, and [`aula-cloud-s2s-contract`](../../crates/aula-cloud-s2s-contract) the types of the calls.

| Place | What it has | Backup |
| --- | --- | --- |
| Postgres | What nobody can make again: the rows | A dump, made at the same time as the backup of `data` |
| `data` | What nobody can make again: the git repositories | One snapshot of the volume |
| The bucket | What a build can make again: the files that the viewers load | None |
| `builds` | What only a build uses, and can make again: the speech and the aula programs | None |

### The built videos have no backup

A build is cheap and fast: that is a goal of aula. The source of each video is in the git repository, in `data`, and a build makes the video again from it. So the bucket and `builds` normally have no backup. When `builds` is lost, each video continues to play, and the next build makes what it needs. When the bucket is lost, no video plays until a person clicks **Retry** on its build. This is on purpose: do not move the built videos to `data`, and do not ask for a backup of the bucket or of `builds`.

## The calls between the two servers

The two servers share most things by a row: a build that a person retries is a row, and the queue reads it. The frontend server calls the git + build server only for what needs the repositories: the commits, the files, Publish, Close, and each clone and push of git. A call is a `POST` with JSON.

| Rule | How |
| --- | --- |
| Only the frontend server gets an answer | Each request has the token of the table [`s2s`](../contracts/stored-data.md#s2s). Postgres makes it with the table, and each server reads it when it starts. There is no setting for it. |
| The two servers have the same calls | Each request has the contract of the calls: a hash of their paths, of the names of the headers, and of each type that a call has. The code makes it (`contract()` of `aula-cloud-s2s-contract`), and a comment does not change it. The git + build server refuses another contract with 409, and the logs of the two servers have both values. |
| A call never changes its meaning | A call that gets another meaning with the same types gets a new path. The hash cannot see such a change. |
| Git goes through the frontend server | It checks the token of git and the access to the project, then sends the push or the clone as a stream. It never has a whole push in memory. |
| The frontend server does not call again by itself | A person, or the agent, does it again. |

The two servers can start in any order. When the git + build server does not answer, or has other calls, this is what works:

| Part | What happens |
| --- | --- |
| The published videos, the lists of the web app (**History** too), the comments, the sign-in, most tools of MCP | They work. |
| Retry, Stop, Restart and Move to top of a build | The row is written. The queue reads it when its server is there. |
| A page or an action that needs git, for example the page of a draft, the page of a video of a draft, the page of a version and Publish | "Try again after 30 seconds." |
| The tool `list` when an open draft has a build that passed, and the tool `show` for a video of a draft | "Try again after 30 seconds." They ask git for the version that the draft started from. No row has it, because another publish can change it. |
| A push and a clone | Git shows "Try again after 30 seconds." |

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

| What names the file | Examples |
| --- | --- |
| Its bytes | The files of a video, its picture, and the copies of the [CDN files](38-asset-host.md) |
| What made it | The player of a version of aula, and the speech of a [sentence by a voice](32-the-host-makes-the-speech-once.md) |

[The contract of the stored data](../contracts/stored-data.md) has the keys. The server can change which site it serves without a change of a file. [The access checks](25-cloud-visibility.md) do not use the key.

### The form of the stored JSON

The server reads the row of a video each time a person opens the page of the video. The JSON of a row never changes, so from aula v1 a server must read the JSON that each earlier 1.x release wrote.

| When | How the type changes |
| --- | --- |
| Before aula v1 | Change it in place ([ADR 27](27-cloud-reset-before-v1.md)). |
| From aula v1 | Add only a field that can be absent (`Option`). No field is removed or gets another meaning. |

[The contract of the stored data](../contracts/stored-data.md#the-stored-json) says which types have this rule.

## The migrations

One SQL file, `crates/aula-cloud-store/migrations/0001_tables.sql`, has all the tables. Each server has the file in it. The first one that starts makes the database when Postgres does not have it, and the tables of a new database.

| When | How the tables change |
| --- | --- |
| Before aula v1 | Edit the file in place. Do not add a second file. Each install then needs a [reset](27-cloud-reset-before-v1.md). |
| From aula v1 | The file never changes. Each change is a new numbered file, and it goes only forward. An install upgrades from each 1.x release to each later 1.x release, and keeps all its data. |

A server does not start on a database that another text of the file made, also when only a comment is different. Its error says to write new names in the settings `databaseUrl` and `repositoriesFolderName`. The folder `data` stays the same, so a backup of it that is already set up continues to work.

## Two changes at the same time

Postgres runs the writes of two requests at the same time. The code is made for the usual case, where nothing else writes. When two changes meet, one of them fails:

| Order | What protects the data | What the second change gets |
| --- | --- | --- |
| 1 | A unique index, and one transaction | The transaction keeps nothing. The answer is 409, "try again". One place in the server makes it from the error of Postgres. |
| 2 | One statement with its condition in `WHERE` | It changes no row: another change was first. |
| 3 | `SELECT … FOR UPDATE` of one row, only where the first two cannot do it: a count for a limit, a refresh token, and a message, a list of fixes and a publish of one draft | It waits, then sees what the first one wrote. |

The server never does a change again by itself.

## A build is in the git + build server, and its programs are child processes

The rows of `builds` are the queue ([ADR 39](39-cloud-build-states.md)). A build runs in the container of the git + build server, with [`crates/aula-cloud-build`](../../crates/aula-cloud-build). `buildsAtOnce` builds run at the same time, and the others wait in the order of their pushes. The queue reads the rows each second.

Each step that can run for long is a program (`git` or aula) in a process group of its own, so the server can kill it. A server for each build would need a second writer of the database and of the files, and could not live longer than the container.

A stop of the git + build server ends its builds. After a crash, the next server ends them as `stopped` when it starts, and makes each one again, one time ([ADR 39](39-cloud-build-states.md#a-lost-build)). A build that waits keeps its place.

## The speech is another server

The setting `speechServerUrl` has the URL of a server that answers a text with a WAV file ([the narration step](../contracts/build-play.md#the-narration-step)). It can be of any maker, because aula finds the word times in the sound. The one that we use is [`phonon-native-en`](https://github.com/lucasavila00/phonon-native-en): it has its own repository and its own image, because it can need another computer. Its voices are English, so aula-cloud supports only English for now ([#2589](https://github.com/lucasavila00/aula/issues/2589)): a server does not start when its setting `videoLanguage` is not `en`. An install has one language, and the build of a repository in another language fails before its packages are installed.

## The types of the pages

The pages and the actions of the frontend server are Rust types in [`crates/aula-cloud-contract`](../../crates/aula-cloud-contract), the one source of both sides. `pnpm install` writes them as TypeScript, with a parser of each and the table of the paths, and the web app is made from that file.

Each other path of the frontend server is in the same table ([`routes.rs`](../../crates/aula-cloud-contract/src/routes.rs)): its host, its methods and who can ask. The match, the guard and each link come from it.

- A change of a field in Rust gives a type error in the web app.
- A page or an action with no handler does not compile.
- The browser checks the props of each page with these parsers.

The data of [the build and play contract](../contracts/build-play.md) is not in this crate, but in [`crates/aula-contract`](../../crates/aula-contract): it is of aula, and the player and the CLI also use it.

## What the frontend server keeps in memory

Each request reads Postgres again, and the bucket, the files and git when it needs them. The lists of the projects, the drafts and the builds, and each page for anyone, read no git: Postgres has a row for each [draft and version](../contracts/stored-data.md#drafts). A copy of the frontend server keeps only the discovery and the keys of the issuer. All that two copies must both know is in Postgres.

| When | What the server does |
| --- | --- |
| A sign-in starts, and the last read is less than 5 minutes old | Uses it: no request to the issuer. |
| The last read is older | Reads again. One request reads, and the others wait for its result. |
| The issuer signed a token with a key that the server does not have | Reads again, at least 5 seconds after the last read. |
| The read fails | Gives the error to each sign-in of the next 5 seconds: 503 when the issuer is down, 500 when a setting is wrong. |

At `/callback`, the server sends the code to the token endpoint of the issuer: only the issuer can say if a code is right. It asks only for a sign-in that it started, and that is not late.

A page asks the issuer at most one time each hour: [ADR 28](28-cloud-own-oauth-for-mcp.md#a-sign-in-and-its-keys) has the rule. The sign-in is a row of the database, and its cookie is a random value.

## The CDN files

The frontend server gives the [CDN files](../contracts/cdn.md) to anyone, and gets each one from aula's CDN.

| Key | What the server does |
| --- | --- |
| In the manifest of this version | Gets the file with one request, and keeps it. |
| Not in the manifest | Answers 404, with no request to aula's CDN. |

## What follows

- Two git + build servers cannot share the volumes. The server takes a lock on the file `aula-cloud.lock` in `data` before it opens the database, and the lock refuses a second server on the same computer.
- In a deploy of the git + build server, pushes, clones, publishes and builds stop for some seconds. The rest works.
- Two releases with the same calls work together, so a deploy can replace the servers one at a time. When a release changes the calls, what needs git says "Try again after 30 seconds." until the two servers have that release.
- On `SIGTERM`, the frontend server lets the running requests end. A push that is longer than the time that the system gives it fails, and the agent runs it again.
- On `SIGTERM`, the git + build server ends the running builds too, and the next one starts them again ([ADR 39](39-cloud-build-states.md#the-stop-of-the-server)). A narration makes the stop 20 seconds longer at most.
- A build gets the CDN files from the app origin, as a player does. The git + build server must thus reach the public URL of the app.
- A proxy in front of the frontend server must keep the `Host` header.
