# ADR 46: aula-cloud is two servers with Postgres, an S3 bucket and two volumes

| | The frontend server | The git + build server |
| --- | --- | --- |
| Crate | [`aula-cloud-bff`](../../crates/aula-cloud-bff) | [`aula-cloud-git-build`](../../crates/aula-cloud-git-build) |
| What it has | The web app, the sign-in, MCP, the videos, the issues and the comments | The git repositories, the queue and the builds |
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
- Each call has a hash of all calls and their types ([`s2s` of `aula-cloud-rules`](../../crates/aula-cloud-rules/src/s2s.rs)). The git + build server refuses another hash. A call that gets another meaning with the same types gets a new path, because the hash cannot see this.
- **No server does a call again by itself.** The person or the agent does it.

When the git + build server does not answer, the videos, the lists, the issues, the comments and the sign-in work. What needs git says "Try again after 30 seconds."

## The check of each minute

A push can lose its rows or its build, for example when Postgres does not answer. So the git + build server compares git with Postgres at its start and then each minute, and repairs what is different:

| For each project | The repair |
| --- | --- |
| Postgres has the head of each branch, and knows if the draft is closed | Copy it from git |
| Postgres has each version of `main` | Copy it from git |
| The head of each open draft has a build | Start the build |

- **There is one repair:** the function that also follows a push.
- **After the start, it repairs a difference only when two rounds see the same one.** A push that is not complete is a difference too, and only the push knows its person.
- **We keep no mark of the last good check.** To compare costs little, and a mark is one more fact that can be wrong.
- Each repair writes one line in the log. A problem that stays, for example a repository that is missing, does not write its line again each minute.

## The copies on GitHub and GitLab

The git repository of a project can have a copy on each of the two ([how to make one](../cloud/install.md#the-copies-on-github-and-gitlab)). aula-cloud stays the source of truth.

- **A push and a publish never wait for a host.** The transaction that writes the rows of a change adds 1 to a number in the row of each copy. A loop of the git + build server reads the rows each second, and pushes.
- **A push that failed is not repeated by itself.** The page shows the text of the host to a person, and the next change or **Copy now** pushes all that is missing. A server that stops during a push does it again at its next start.
- **Each copy has its own key.** It opens one repository, and it continues to work when the person who added it leaves. The private key is a file beside the repository: no row, page, tool or log has it.
- **Never a force push.** A ref of aula-cloud only moves forward, so a push that the host refuses is a change that another person made there.
- **Only github.com and gitlab.com.** Their addresses and their host keys are in the code ([`CopyHost`](../../crates/aula-cloud-rules/src/copies.rs)), so ssh accepts no other server.

## Why a bucket and a volume

To watch a video and to build a video have different needs:

| | Watch | Build |
| --- | --- | --- |
| Who waits | Each viewer | The person who pushed |
| If it stops | Not acceptable. So many copies of the frontend server can run at the same time. | A few minutes are fine. So one git + build server is enough. |
| What it reads | Only Postgres and the bucket, which each copy can reach | A folder on its own disk, which is fast |

| Place | What it has | Backup |
| --- | --- | --- |
| Postgres and `data` | What nobody can make again. The git repositories in `data` are the source of truth, and not a cache. `data` has the keys of their copies too. | Yes, of the same moment |
| The bucket | All that a viewer needs, and the files of the web app. It is the only place of the published videos. | Yes. It can be of a later moment, because an object never changes. The MP4 files in `downloads/` need none: the bucket deletes them after some days. |
| `builds` | Only a cache of what is expensive to make or to download: the asset cache of `aula build-cloud`, with the speech, the CDN files and the npm packages of the projects, the sounds of the speech server, and the aula programs. All the builds share it. The frontend server never reads it. | None |

- **When `builds` is lost,** no video stops and no data is lost. The next builds only take longer. With a provider that you pay, [they cost money again](../cloud/install.md#the-cost-of-a-lost-volume).
- **A published video never goes down.** After a loss of the bucket, a person puts its backup back. Do not write code that repairs or builds again the lost files of the bucket.

Do not move the built videos to `data`.

## The files of the web app

During a deploy, frontend servers of two releases answer at the same time, and a browser can ask one for a file of the other. So the bucket has the files of the web app of each release.

- A frontend server puts the files that are not there when it starts. It answers a request only after that.
- `/app/<path>` reads only the bucket. The image has the files only to put them there.
- Nobody deletes the files of an old release: a tab can stay open for a long time.

## A file never changes

- The first write of a key wins. A retry, a publish and an archive leave each stored file as it is, so each link keeps its bytes.
- The name of a file comes from its bytes, or from what made it: the player of a version of aula, a file of the CDN, or [the speech of a sentence](59-speech-is-one-sentence.md). [The contract of the stored data](../contracts/stored-data.md) has the keys.
- An object of the bucket says nothing about access. The rows of the database, and the files that they name, decide.
- When S3 fails, the build stops or the request gets an error. The server tries again only at its start, when it waits for the bucket.
- `/aula-cdn/` gives [the CDN files](38-asset-host.md) to anyone, but only a file of the manifest.

### The form of the stored JSON

The files of the bucket have JSON that never changes. Before aula v1, its type can change in place, with a [reset](27-cloud-reset-before-v1.md), when it costs too much work to read the old files. From aula v1, a server must read what each earlier 1.x release wrote: add only a field that can be absent. [The contract](../contracts/stored-data.md#the-stored-json) says which types have this rule.

## The migrations

The numbered SQL files in [`migrations/`](../../crates/aula-cloud-store/migrations) make the tables. A server runs the new files when it starts, each one in one transaction. When two servers start at the same time, the second one waits.

- **A change of the tables is a new numbered file, which keeps the data.** It goes only forward.
- **A released file never changes.** A server does not start on a database that another text of a file made.

Before aula v1, two more things are possible:

- A change that is so big that it costs too much work to keep the data can need a [reset](27-cloud-reset-before-v1.md) instead.
- Aula v1 starts with one file: the files before it become one again.

## Two changes at the same time

When two changes meet, one of them fails, and the server does not try again. Use the first protection that works:

1. A unique index, and one transaction. The answer is 409, "try again".
2. One statement with its condition in `WHERE`.
3. `SELECT … FOR UPDATE`, only where the first two cannot do it. [A limit of a person](34-cloud-rate-limits.md#a-person-can-go-over-a-limit) has no lock.

## The builds and the speech

A build runs in the container of the git + build server.

The speech server is another program, with its URL in the config. It can be of any maker: it has [the API of aula](../contracts/speech-server.md), and it can call a provider that you pay. aula-cloud knows no provider and has no key of one.

Only the git + build server asks it, also for a [narration URL](65-the-roles-in-an-organization.md#a-narration-url), and keeps each sound. So an install pays for a sentence one time.

The server gives the list of its voices and the sound of a sentence, and [aula finds the times of the words](59-speech-is-one-sentence.md#one-sentence-for-each-call).

## The language of a video

aula-cloud does not know the language of a video. The `aula` command reads `language` of the `aula.json` of each project, so one organization can have a project in English and one in Spanish. [A project has one language](24-one-unit-a-project.md#all-its-files-are-in-the-folder).

- The config of an install has no language, and an install offers its voices of each language that aula has.
- A voice that does not speak the language of its project stops the build before a sentence is spoken.
