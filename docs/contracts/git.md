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
| Token | The MCP tool `remote` gives it. It can read and write. It expires after 1 hour. |
| Header | `Authorization: Bearer <token>`. Send it only on the `/git/` paths. Send one `Authorization` header in each request. |

## The refs

Each repository has these refs, and no others.

| Ref | What it points to | What moves it |
| --- | --- | --- |
| `refs/heads/main` | The newest published version. | Only a publish. A push to `main` is refused. |
| `refs/heads/<draft>` | The newest commit of a draft. | A push of the draft. |
| `refs/archive/<draft>/published-<version>` | The head of the draft when it was published as version `<version>`. | A publish makes it. It never moves. |
| `refs/archive/<draft>/closed-<unix seconds>` | The head of the draft when it was closed at `<unix seconds>`. | A close makes it. It never moves. |

No ref is ever deleted. A ref moves only forward: its new commit has its old commit in its history.

## A push

aula-cloud checks each push before it changes the repository. If one check fails, aula-cloud refuses the whole push and changes nothing.

| Check | A push passes when | A push is refused when | The message of the refusal |
| --- | --- | --- | --- |
| One draft | It changes one ref. | It changes two or more refs. | `push one draft at a time: git push origin <draft>` |
| Not main | The ref is not `refs/heads/main`. | The ref is `refs/heads/main`. | `main is protected: push a draft, then publish` |
| A branch | The ref starts with `refs/heads/`. | The ref is a tag or another kind of ref. | `push a draft: a ref of refs/heads/` |
| No delete | The push gives the draft a new commit. | The push deletes the draft. | `a draft is never deleted: close it in the app` |
| Forward only | The new commit has the old head of the draft in its history. | The new commit does not have the old head. This is a force push, or a new draft with a name that is already used. | `the draft <draft> has commits that this push does not have: merge them (git pull --no-rebase) and push again, or push to a new name, for example <draft>-2` |
| Committer | The committer email of each new commit is the email of the token. The author is not checked. | A new commit has another committer email. | `commit <commit> has the committer <other>, but this token is for <email>. Run: git config user.email <email>, then amend the commit and push again.` |
| One token | The request has one `Authorization` header. | The request has two `Authorization` headers. | `this request has two Authorization headers. A clone keeps one token: …` |
| Token | The token is valid. | The token is expired or wrong. | `the aula-cloud token of this clone expired. Call the tool remote of aula-cloud …` |

git shows each message as `fatal: remote error: <message>`.

## A publish

A publish adds one commit to `main`. Only aula-cloud makes this commit. Nobody pushes it.

| Part of the commit | Value |
| --- | --- |
| Parent | The commit of `main` before the publish. The commit has only this parent. |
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
Published-by: <email>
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
| `Published-by:` | The email of the person who published. | 1 |
| `Aula:` | The version of aula that built `Source`. | 1 |
| `Squashed:` | One commit of the draft, and its subject. Oldest first. | 1 or more |

The lines are in this order. A line break inside a value becomes a space.

### The version, as data

aula-cloud reads each commit of `main` into this type (`aula-cloud-core/src/version.ts`).

```ts
interface Version {
  /** `<version>`: 1 for the first commit of main. */
  number: number;
  /** The first line of the message. */
  title: string;
  /** The `Draft:` line. */
  draft: string;
  /** The `Source:` line: a commit of the draft. */
  source: string;
  /** The `Published-by:` line. */
  publishedBy: string;
  /** The `Aula:` line. */
  aula: string;
  /** The `Squashed:` lines, oldest first. */
  squashed: { commit: string; subject: string }[];
  /** The committer time of the commit, ISO 8601. */
  date: string;
  /** The commit of main. */
  commit: string;
}
```
