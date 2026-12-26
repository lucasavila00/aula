# ADR 31: Git is the only ledger of what happens in an aula-cloud project

## Decision

Git is the only source of the drafts and the versions: the commits of each draft, each publish and each close.

The table [`activity`](../contracts/stored-data.md#activity) also has a row for each push, publish and close, as for each other action of a person or an agent. Only the page **Activity** reads it, to show who did what and when.

| Activity        | Where git records it                                                        |
| --------------- | --------------------------------------------------------------------------- |
| Work on a draft | The commits of `refs/heads/<draft>`                                         |
| A publish       | One squash commit on `main`, and `refs/archive/<draft>/published-<version>` |
| A close         | `refs/archive/<draft>/closed-<unix seconds>`                                |
| Who did it      | The trailer `Published-by` of the squash commit, the committer of each commit. The person of a close is in [`drafts`](../contracts/stored-data.md#drafts) |

A page and a tool show the person that the server checked: the committer of a pushed commit, and `Published-by` of a version. They do not show the author of a commit: git does not check it.

The history of a project is the first-parent history of `main`.

Only Publish writes `main`. Each version has the previous tip as its only parent. The [version writer](../../crates/aula-git-server/src/publish.rs) keeps the draft id, source commit, reviewed base and publisher in Git trailers. A new draft can start from the source commit of a version because the source and its squash have the same tree.

Pushes can only advance a draft. Publish and Close retain its ref and record the head under an archive ref. A published draft is finished, as a merged branch: its work is in `main`, and a push to it is refused with the commands for a new draft. The work of a closed draft is not in `main`, so a push opens it again. The branch id stays taken even when the display name changes. This makes commit links stable for reviews. A commit is the newest one of only one draft or one version ([ADR 56](56-a-commit-has-one-draft-or-one-version.md)).

The database has a copy of the small facts that the lists and the videos need: one row for each [draft](../contracts/stored-data.md#drafts) and one for each [version](../contracts/stored-data.md#versions). The code that changes Git writes the row right after Git. A stop of the server between the two can leave an old row, so the server writes the rows again from Git when it starts. The history of a branch, a commit, the changes of a video and the files come from Git.

The database also holds data outside Git work, including draft names, who pushed a draft and when, who closed it, [people](65-two-access-levels.md) and [builds](39-cloud-build-states.md).

The narrators of a video are in its source. A change of them is a commit, like any other change.
