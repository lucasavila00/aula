# Contract: aula-cloud git

aula-cloud keeps the source of each project in one git repository. People and agents clone it and push drafts to it. A person publishes a draft to `main` in the web app.

## Terms

| Term | Meaning | Example |
| --- | --- | --- |
| `<app>` | The origin of the aula-cloud install. | `https://videos.example.com` |
| `<address>` | An address of the project ([Addresses](public-urls.md#addresses)). A clone with an old address continues to pull and push. | `finance` |
| `<draft>` | The name of a git branch that is not `main`. One draft is one branch. | `lucas-video-01-edit-1219` |
| `<version>` | The number of a published version. Version 1 is the commit of `main` with `Base: none`, the next is version 2, and so on. Only the first-parent history of `main` is counted. | `7` |
| `<unix seconds>` | A time, in seconds since 1970-01-01 UTC. | `1766233200` |
| `<commit>` | A commit id: 40 lowercase hexadecimal characters. | `3f2a…` |
| `<email>` | The email of the person who signed in to aula-cloud. | `ana@example.com` |

## The remote

| Item | Value |
| --- | --- |
| URL | `<app>/<org address>/git/<address>.git` |
| Protocol | git smart HTTP |
| Token | The MCP tool `remote` gives it. It can read and write. It expires after 1 hour, and when the MCP client that asked for it is signed out. |
| Header | `Authorization: Bearer <token>`. Send it only on the `/git/` paths of the organization. Send one `Authorization` header in each request. |

## The refs

Only the following refs are allowed. Before the first publish, `main` can be absent.

| Ref | What it points to | What moves it |
| --- | --- | --- |
| `refs/heads/main` | The newest published version. | Only a publish. A push to `main` is refused. |
| `refs/heads/<draft>` | The newest commit of a draft. | A push of the draft, or [the merge of a new version](#a-new-version-in-the-open-drafts). |
| `refs/archive/<draft>/published-<version>` | The head of the draft when it was published as version `<version>`. | A publish makes it. It never moves. |
| `refs/archive/<draft>/closed-<unix seconds>` | The head of the draft when it was closed at `<unix seconds>`. A second close in the same second has the next free second. | A close makes it. It never moves. |

Publish and Close keep the draft branch and archive its head. A published draft is finished: a push to it is refused. A push to a closed draft opens it again. No ref is ever deleted. A ref moves only forward: its new commit has its old commit in its history.

### The copies

A project can have a copy on GitHub and one on GitLab ([how to make one](../cloud/install.md#the-copies-on-github-and-gitlab)). After each change of a ref, aula-cloud pushes all the refs of the table to each copy, with the same names and the same commits:

- **All or nothing** (`git push --atomic`), and never a force push. No ref of a copy is deleted.
- When the repository there has a commit that the project does not have on one of these refs, the host refuses the push.
- The copy can be later than the project. Nothing comes from a copy to aula-cloud.

## A push

aula-cloud checks each push before it changes the repository. If one check fails, aula-cloud refuses the whole push and changes nothing.

The server reports a refused ref with `ng` and a token error with `ERR`. The table gives examples of the messages. Git can show a refusal as `fatal: remote error: <message>`. The wording can change.

| Check | A push passes when | A push is refused when | Example message |
| --- | --- | --- | --- |
| One draft | It changes one ref. | It changes two or more refs. | `push one draft at a time: git push origin <draft>` |
| Not main | The ref is not `refs/heads/main`. | The ref is `refs/heads/main`. | `main is protected: push a draft, and a person publishes it in the web app` |
| A branch | The ref starts with `refs/heads/`. | The ref is a tag or another kind of ref. | `push a draft: a ref of refs/heads/` |
| No delete | The push gives the draft a new commit. | The push deletes the draft. | `a draft is never deleted: close it in the app` |
| Not published | The draft has no ref `refs/archive/<draft>/published-<version>`. | The draft is published. | `the draft <draft> is published as version <version>, so it takes no more commits. Put your new commits in a new draft: …` and the [commands](#a-push-to-a-published-draft) |
| Forward only | The new commit has the old head of the draft in its history. | The new commit does not have the old head. This is a force push, or a new draft with a name that is already used. | `the draft <draft> has commits that this push does not have: merge them (git pull --no-rebase) and push again, or push to a new name, for example <name>` |
| Not a version ([ADR 56](../adr/56-a-commit-has-one-build.md)) | The new commit is not the commit of a version. It can be the commit of another draft. | The new commit is the commit of a version. | `This commit is already published as version <version>.`, then `Make a commit first, then push the new draft.` |
| Free name | No branch is a folder of the name, and the name is not a folder of a branch. `main` is a branch also before the first publish. | For example, the push is of `maria/two-columns`, and the draft `maria` exists. Or the push is of `main/fix`. | `git cannot have the branch <draft> and the branch <other>: push to a new name, for example <name>` |
| Committer | The committer email of each new commit is the email of the token. The author is not checked. | A new commit has another committer email. | `commit <commit> has the committer <other>, but this token is for <email>. Run: git config user.email <email>, then amend the commit and push again.` |
| File size | Each file in each new commit is not larger than [**Largest file in a push**](../cloud/install.md#the-settings), in megabytes of 1,000,000 bytes. | A new commit has a larger file, also when a later commit of the push deletes it. | `` `media/intro.mp4` has more than 50 MB: make it smaller, and take it out of each commit of this push. The page Settings of the Install Admin Panel has this limit: Largest file in a push. `` |
| Not archived | The project is not archived. A clone and a fetch do not have this check. | The project is [archived](../adr/83-an-archive-hides-a-project.md). | `the project <address> is archived` |
| One token | The request has one `Authorization` header. | The request has two `Authorization` headers. | `this request has two Authorization headers. A clone keeps one token: …` |
| Token | The token is valid for the project of the address. A clone and a fetch have this check too. | There is no token, or it is expired, wrong or of another project. The answer is the same when no project has the address, and when the project is archived and the person cannot read it. | `the aula-cloud token of this clone expired or is not for this address. Call the tool remote of aula-cloud …` |
| Sign-in | aula-cloud can ask the identity provider if the person still has access. | The provider is down. Push again later with the same token. | `<issuer> is down: try again` |
| Role | The person of the token is a [writer](../adr/65-the-roles-in-an-organization.md) of the organization. A clone and a fetch do not have this check. | The person is now a reader. | `The role Writer is necessary to push to a project. An organization admin can give it.` |
| Builds of the hour | The person of the token has room for one more build in this hour: [**Builds per hour**](../cloud/install.md#the-settings). A clone and a fetch do not have this check. | The person has the most builds of the hour. Push again after the time of the message. | `Build limit reached: 30 builds in one hour for ana@example.com. Try again after 2027-01-03 14:05 UTC. The page Settings of the Install Admin Panel has this limit: Builds per hour.` |
| Speech | The person of the token is under [each limit in dollars](../cloud/install.md#the-limits-in-dollars). A clone and a fetch do not have this check. | The speech of the person cost too much. Push again after the time of the message. | `Speech limit reached: $4.00 in one hour. ana@example.com used $4.12. Try again after 2027-01-03 14:05 UTC. The page Settings of the Install Admin Panel has this limit: Speech per hour.` |
| The git server | It answers. A clone and a fetch have this check too. | It does not answer, for example in a deploy. Run the same command again. | `Try again after 30 seconds.` |

The pushes to one repository run one at a time.

A push that started continues to its end, also when the token expires.

### The output of a push

After a push that passes, the server sends lines in side band 2, and git shows them. The wording can change.

```text
remote: build 122, run 456. For the videos or the errors, call draft with acme/finance and leverage-ratio.
remote: Draft page, for the person to review when the build passed:
remote:   https://videos.example.com/acme/projects/finance/drafts/leverage-ratio
```

| Line | For | When it is absent |
| --- | --- | --- |
| The build of the commit, and its run with the number that the MCP tools `run`, `stop`, `retry`, `errors` and `warnings` take. Then the MCP tool that gives the result of the build | The agent | The commit waits for its first build, and the next line says why. |
| Another draft had the commit already: `build 122, run 456, makes this commit already`, `build 122 of this commit passed already` or `build 122, run 456, of this commit did not pass`. It takes the place of the line above, with the same tool | The agent | This push started the build. |
| The draft page | The person | The work that follows the push failed (the log of the server has the error). Then the line of the build is absent too. |

A refused push has none of these lines. A client that does not ask for the side band gets none.

### A push to a published draft

The message has the commands that put the new commits in a new draft. They work as they are, in the clone that made the push:

```text
the draft ana/bonds is published as version 7, so it takes no more commits. Put your new commits in a new draft:
git fetch origin
git switch -c ana/bonds-2 9c41d08
git rebase --onto origin/main 3f2a91c
git push origin ana/bonds-2
```

| Part | Value |
| --- | --- |
| `ana/bonds-2` | A free name: the first one of `<draft>-2`, the same with a `-` for each `/`, `<draft>-3`, and so on. Each refusal with a new name gives this one. A name with a special character of the shell has quotes. |
| `9c41d08` | The commit that the push sent. |
| `3f2a91c` | The head of the draft that was published. `main` has it and the commits before it, so the rebase takes only the commits after it. |

The message has no `git fetch` and no `git rebase` when the new commits have a merge, when the push does not have the published head, or when it has the commit of the version. The new draft then has the commits as they are.

## A publish

A publish takes the reviewed draft head (`commit`), which must still be the head of the draft. The draft must [have the newest version](../adr/31-cloud-git-owns-the-work.md#what-git-keeps). If it does not, the publish is refused, and the page of the draft says so before: merge `main` into the draft, push, and review the new diff. A draft is published one time. A draft with no commit after the newest version is refused.

A publish adds one commit to `main`. Only aula-cloud makes this commit. Nobody pushes it.

| Part of the commit | Value |
| --- | --- |
| Parents | The previous head of `main`, when there is one, then the reviewed draft commit. Version 1 has only the draft commit. |
| Tree | The tree of the reviewed draft commit. |
| Author | The person who published. |
| Committer | aula-cloud. |
| Message | See below. |

A publish also makes the ref `refs/archive/<draft>/published-<version>`.

### The message

```text
<title>

Draft: <draft>
Source: <commit>
Base: <commit> or none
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
| `Base:` | The previous commit of `main`. The first version has `none`. | 1 |
| `Published-by:` | The signed-in publisher’s email at the time of the publish. | 1 |
| `Aula:` | The version of aula that built `Source`. | 1 |
| `Squashed:` | One commit of the draft, and its subject. The subject can be empty. Oldest first. | 1 or more |

From aula v1, no line of today changes or is removed. A new kind of line can be absent: the server reads each version that an earlier release published.

The lines are in this order. A line break inside a value becomes a space.

Use full commit IDs for `Source`, `Base` (after version 1) and `Squashed`. Each ID has 40 lowercase hexadecimal characters. Use one space after each colon. When a commit has no subject, end its `Squashed` line immediately after its ID.

The title must be nonempty. The title, the values and the subjects have no leading or trailing ASCII whitespace. Each trailer must have a value. Reject missing, unknown or out-of-order trailers. Only `Squashed` can occur more than once. The writer ends the message with a newline. A reader ignores trailing newlines.

### A new version in the open drafts

aula-cloud can add a new version to an open draft by itself. [ADR 81](../adr/81-a-merge-keeps-each-video-as-it-was.md) says when. The draft then has one new commit:

| Part of the commit | Value |
| --- | --- |
| Parents | The head of the draft, then the commit of the version on `main`. |
| Author and committer | The committer of the head of the draft. |
| Message | `Version <version> added` |

A push that does not have this commit is refused by the check "Forward only". Run `git pull --no-rebase`, and push again.

### The version, as data

Each commit of the first-parent history of `main` gives one version, until the commit with `Base: none`: that is version 1. The number goes up by one for each next commit. The newest version is first.

The type is [`Version`](../../crates/aula-cloud-rules/src/git/history.rs). The [writer](../../crates/aula-cloud-git/src/publish.rs) and the [reader](../../crates/aula-cloud-git/src/read.rs) obey the rules of the message. A reader that finds another message in the history of `main` gives an error.
