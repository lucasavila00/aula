# ADR 31: Git owns the work of an aula-cloud project, and Postgres owns what people do about it

## Decision

Each fact has one owner.

| Owner | Data |
| --- | --- |
| **Git** | The commits and the files. The head of each draft. That a draft is published or closed, and when. Each version: its number, title, draft, source, base, publisher and time. All that the code of a video says. |
| **Postgres** | What people write or do in aula-cloud: the name of a draft, who pushed it and when, who closed it, the comments, the threads, the list of fixes, the [people](65-two-access-levels.md), the settings of a project and the activity. Also the [builds](39-cloud-build-states.md), their sites and their results. |

Postgres also has [a copy of some facts of git](#the-copy-of-git-in-postgres). No server keeps a fact of git in its memory ([ADR 46](46-cloud-server.md#what-the-frontend-server-keeps-in-memory)).

The table [`activity`](../contracts/stored-data.md#activity) also has a row for each push, publish and close, as for each other action of a person or an agent. Only the page **Activity** reads it, to show who did what and when.

## What git records

| Activity        | Where git records it                                                        |
| --------------- | --------------------------------------------------------------------------- |
| Work on a draft | The commits of `refs/heads/<draft>`                                         |
| A publish       | One squash commit on `main`, and `refs/archive/<draft>/published-<version>` |
| A close         | `refs/archive/<draft>/closed-<unix seconds>`                                |
| Who did it      | The trailer `Published-by` of the squash commit, the committer of each commit. |

A page and a tool show the person that the server checked: the committer of a pushed commit, and `Published-by` of a version. They do not show the author of a commit: git does not check it.

The history of a project is the first-parent history of `main`.

Only Publish writes `main`. Each version has the previous tip as its only parent. The [version writer](../../crates/aula-git-server/src/publish.rs) keeps the draft id, source commit, reviewed base and publisher in Git trailers. A new draft can start from the source commit of a version because the source and its squash have the same tree.

Pushes can only advance a draft. Publish and Close retain its ref and record the head under an archive ref. A published draft is finished, as a merged branch: its work is in `main`, and a push to it is refused with the commands for a new draft. The work of a closed draft is not in `main`, so a push opens it again. The branch id stays taken even when the display name changes. This makes commit links stable for reviews. A commit is the newest one of only one draft or one version ([ADR 56](56-a-commit-has-one-draft-or-one-version.md)).

The narrators of a video are in its source. A change of them is a commit, like any other change.

## The copy of git in Postgres

The lists sort and filter the drafts and the versions of many projects, so Postgres has a copy of the facts that they need. The pages read the drafts and the versions only from the copy, so two pages do not disagree. The commits of a draft, the changes and the files come from git.

| Table | A copy of git | Of Postgres |
| --- | --- | --- |
| [`drafts`](../contracts/stored-data.md#drafts) | `head`, `subject`, `closed_at` | `name`, `pushed_by`, `pushed_at`, `closed_by` |
| [`versions`](../contracts/stored-data.md#versions) | `number`, `"commit"`, `draft`, `source`, `title`, `published_by`, `published_at` | None |

- Only the function `copy_from_git` of `aula-cloud-git-build` writes the copy, always from git. [ADR 39](39-cloud-build-states.md#the-first-build-of-a-commit) says when it runs.
- When the copy and git are different, git is right. The next `copy_from_git` of the branch corrects the row of a draft, and adds the rows of the versions that have none.
- A push writes its own person and time in `pushed_by` and `pushed_at`. They come from the commit only when the push lost its row.
- `published_by` has the id of the person. Git has the email of that person.
- The other tables have a commit, a branch or the subject of a commit only to say what a row is about. These values never change, so they are not a copy that must follow git.
