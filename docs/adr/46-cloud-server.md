# ADR 46: aula-cloud is two servers with Postgres, an S3 bucket and two volumes

| | The frontend server | The git + build server |
| --- | --- | --- |
| Crate | [`aula-cloud-bff`](../../crates/aula-cloud-bff) | [`aula-cloud-git-build`](../../crates/aula-cloud-git-build) |
| What it has | The web app, the sign-in, MCP, the videos and the comments | The git repositories, the queue and the builds |
| Who reaches it | Browsers, git and agents | Only the frontend server |
| Copies | One or more | One |
| Volumes | None | `data` and `builds` |

A video and a page need only Postgres and the bucket. So a deploy of the git + build server stops no video.

- The frontend server keeps in its memory only the public data of the issuer.
- A lock on the folder `data` refuses a second git + build server.
- No server runs as root.

## The calls between the two servers

A retry is only a row, which the queue reads. The frontend server calls the other one only for what needs the repositories.

- Each call has a token that Postgres makes.
- Each call has a hash of all calls and their types ([`aula-cloud-s2s-contract`](../../crates/aula-cloud-s2s-contract)). The git + build server refuses another hash. A call that gets another meaning with the same types gets a new path, because the hash cannot see this.
- **No server does a call again by itself.** The person or the agent does it.

When the git + build server does not answer, the videos, the lists, the comments and the sign-in work. What needs git says "Try again after 30 seconds."

## The check of each minute

A push can lose its rows or its build, for example when Postgres does not answer. The bucket has no backup, so it can lose files. So the git + build server compares git with Postgres, and Postgres with the bucket, at its start and then each minute, and repairs what is different:

| For each project | The repair |
| --- | --- |
| Postgres has the head of each branch, and knows if the draft is closed | Copy it from git |
| Postgres has each version of `main` | Copy it from git |
| The head of each open draft has a build | Start the build |
| The bucket has the site file of the head of each open draft and of `main`, when the newest build of that commit passed | Start the next build of the commit |

- **There is no second way to repair:** the check calls the function that follows a push, or the one that a Retry uses.
- **After the start, it repairs a difference only when two rounds see the same one.** A push that is not complete is a difference too, and only the push knows its person.
- **We keep no mark of the last good check.** To compare costs little, and a mark is one more fact that can be wrong.
- **The check looks only for the site file.** The other files of a site are not looked for, so the check sends one request to the bucket for each head: 43,200 in 30 days.
- Only the answer "not there" starts a build. An error of S3, or a bucket that is not there, starts none.
- A build for a lost site has the person of the build before it, but it does not count for the hourly limit and is not in the activity. When it fails, the check starts no other one: a person retries.
- Each repair writes one line in the log. A problem that stays, for example a repository that is missing, does not write its line again each minute.

## Why a bucket and a volume

To watch a video and to build a video have different needs:

| | Watch | Build |
| --- | --- | --- |
| Who waits | Each viewer | The person who pushed |
| If it stops | Not acceptable. So many copies of the frontend server can run at the same time. | A few minutes are fine. So one git + build server is enough. |
| What it reads | Only Postgres and the bucket, which each copy can reach | A folder on its own disk, which is fast |

| Place | What it has | Backup |
| --- | --- | --- |
| Postgres and `data` | What nobody can make again. The git repositories in `data` are the source of truth, and not a cache. | Yes, of the same moment |
| The bucket | All that a viewer needs. A build can make it again. | None |
| `builds` | Only a cache of what is expensive to make or to download: the asset cache of `aula build-cloud`, with the speech and the CDN files, the sounds of the speech server, and the aula programs. All the builds share it. The frontend server never reads it. | None |

- **When `builds` is lost,** no video stops and no data is lost. The next builds only take longer. With a provider that you pay, [they cost money again](../cloud/install.md#the-cost-of-a-lost-volume).
- **When the bucket is lost,** the check builds the head of each open draft and of `main` again. A person retries an older version. The logs of the old builds are lost.

This is on purpose: do not move the built videos to `data`, and do not ask for a backup of the bucket or of `builds`.

## A file never changes

- The first write of a key wins. A retry, a publish and an archive leave each stored file as it is, so each link keeps its bytes.
- The name of a file comes from its bytes, or from what made it: the player of a version of aula, a file of the CDN, or [the speech of a sentence](59-speech-is-one-sentence.md). [The contract of the stored data](../contracts/stored-data.md) has the keys.
- An object of the bucket says nothing about access. The rows of the database, and the files that they name, decide.
- When S3 fails, the build stops or the request gets an error. The server does not try again.
- `/aula-cdn/` gives [the CDN files](38-asset-host.md) to anyone, but only a file of the manifest.

### The form of the stored JSON

The files of the bucket have JSON that never changes. Before aula v1, change its type in place ([ADR 27](27-cloud-reset-before-v1.md)). From aula v1, a server must read what each earlier 1.x release wrote: add only a field that can be absent. [The contract](../contracts/stored-data.md#the-stored-json) says which types have this rule.

## The migrations

One SQL file, [`0001_tables.sql`](../../crates/aula-cloud-store/migrations/0001_tables.sql), has all the tables.

| When | How the tables change |
| --- | --- |
| Before aula v1 | Edit the file in place. Do not add a second file. Each install then needs a [reset](27-cloud-reset-before-v1.md): a server does not start on the tables of another text of the file. |
| From aula v1 | The file never changes. Each change is a new numbered file, and it goes only forward. |

## Two changes at the same time

When two changes meet, one of them fails, and the server does not try again. Use the first protection that works:

1. A unique index, and one transaction. The answer is 409, "try again".
2. One statement with its condition in `WHERE`.
3. `SELECT … FOR UPDATE`, only where the first two cannot do it, for example to count for a limit.

## The builds and the speech

A build runs in the container of the git + build server.

The speech server is another program, with its URL in the settings. It can be of any maker: it has [the API of aula](../contracts/speech-server.md), and it can call a provider that you pay. aula-cloud knows no provider and has no key of one.

Only the git + build server asks it, also for a [narration URL](65-two-access-levels.md#a-narration-url), and keeps each sound. So an install pays for a sentence one time.

The server gives the list of its voices and the sound of a sentence, and [aula finds the times of the words](59-speech-is-one-sentence.md#one-sentence-for-each-call).

## One language

An install has one language, `videoLanguage` of its settings, for all its projects and voices. A company with videos in two languages has two installs.

- For now it can only be English: a server does not start with another value.
- A build of a project in another language fails in its check, before a sentence is spoken.
