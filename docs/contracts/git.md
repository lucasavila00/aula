# Contract: aula-cloud git

aula-cloud keeps the source of each repository in git. People and agents clone it, push drafts to it, and publish drafts to `main`.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<app>` | The origin of the aula-cloud install. | `https://videos.example.com` |
| `<repository>` | The name of a repository. 1 to 63 characters: letters, digits, `-` and `_`. The first character is a letter or a digit. | `finance` |
| `<draft>` | The name of a git branch that is not `main`. One draft is one branch. | `lucas-video-01-edit-1219` |
| `<version>` | The number of a published version. The first commit of `main` is version 1, the next is version 2, and so on. Only the first-parent history of `main` is counted. | `7` |
| `<unix seconds>` | A time, in seconds since 1970-01-01 UTC. | `1766233200` |
| `<commit>` | A commit id: 40 lowercase hexadecimal characters. | `3f2a…` |
| `<email>` | The email of the person who signed in to aula-cloud. | `ana@example.com` |

## The remote

| Item | Value |
| --- | --- |
| URL | `<app>/git/<repository>.git` |
| Protocol | git smart HTTP |
| Token | A token permits reads and writes. It expires after 1 hour. |
| Header | `Authorization: Bearer <token>`. Send it only on the `/git/` paths. Send one `Authorization` header in each request. |

## The refs

A repository can have the following refs. Before the first publish, `main` can be absent.

| Ref | What it points to | What moves it |
| --- | --- | --- |
| `refs/heads/main` | The newest published version. | Only a publish. A push to `main` is refused. |
| `refs/heads/<draft>` | The newest commit of a draft. | A push of the draft. |
| `refs/archive/<draft>/published-<version>` | The head of the draft when it was published as version `<version>`. | A publish makes it. It never moves. |
| `refs/archive/<draft>/closed-<unix seconds>` | The head of the draft when it was closed at `<unix seconds>`. | A close makes it. It never moves. |

Publish and Close keep the draft branch and archive its head. A later push to the draft reopens it. No ref is ever deleted. A ref moves only forward: its new commit has its old commit in its history.

## A push

aula-cloud checks each push before it changes the repository. If one check fails, aula-cloud refuses the whole push and changes nothing.

| Reason for refusal | How to proceed |
| --- | --- |
| The push changes several refs. | Push one draft at a time. |
| The destination is `main`, a tag or another ref outside the draft branches. | Push a draft under `refs/heads/`. Publish the draft to update `main`. |
| The push deletes a branch. | Close the draft in the app. |
| The new commit omits the current draft head from its history. | Merge the current head to permit a fast-forward, or use a new draft name. |
| A new commit has a committer email different from the token's email. | Set the committer email to match the token and correct the affected commits. The author can differ. |
| The request has several authorization headers. | Send one header with one token. |
| The token is invalid or expired. | Obtain a new token. |

The server reports a refused ref with `ng` and a token error with `ERR`. Clients can display these errors differently.

## A publish

A publish adds one commit to `main`. Only aula-cloud makes this commit. Nobody pushes it.

| Part of the commit | Value |
| --- | --- |
| Parent | The first publish has no parent. Each later publish has one parent, the previous head of `main`. |
| Tree | The tree of the draft. If `main` moved after the draft started, the tree of the merge of the draft and `main`. |
| Author | The person who published. |
| Committer | aula-cloud. |
| Message | See below. |

A publish also makes the ref `refs/archive/<draft>/published-<version>`.

### The message

```text
<title>

Draft: <draft>
Source: <commit>
Published-by: <identity>
Aula: <aula version>
Squashed: <commit> <subject>
Squashed: <commit> <subject>
```

| Line | Meaning | How many |
| --- | --- | --- |
| `<title>` | The title of the version. | 1, the first line |
| empty line | | 1 |
| `Draft:` | The draft that was published. | 1 |
| `Source:` | The commit of the draft that was built and reviewed. | 1 |
| `Published-by:` | The signed-in publisher’s email, or the subject of the session if it has no email. | 1 |
| `Aula:` | The version of aula that built `Source`. | 1 |
| `Squashed:` | One commit of the draft, and its subject. The subject can be empty. Oldest first. | 1 or more |

The lines are in this order. A line break inside a value becomes a space.

The [version parser](../../packages/aula-cloud-core/src/version.ts) reads these lines from the published commit. Use the full 40-character commit IDs for `Source` and `Squashed`.
