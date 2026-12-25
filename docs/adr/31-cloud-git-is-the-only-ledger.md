# ADR 31: Git is the only ledger of what happens in an aula-cloud project

## Decision

Git is the only source of the drafts and the versions: the commits of each draft, each publish and each close. No table is a source of them.

The table [`activity`](../contracts/stored-data.md#activity) is not a source of them. It has a row for each action of a person or an agent, also for a push, a publish and a close. Only the page **Activity** reads it, to show who did what and when.

| Activity        | Where git records it                                                        |
| --------------- | --------------------------------------------------------------------------- |
| Work on a draft | The commits of `refs/heads/<draft>`                                         |
| A publish       | One squash commit on `main`, and `refs/archive/<draft>/published-<version>` |
| A close         | `refs/archive/<draft>/closed-<unix seconds>`                                |
| Who did it      | The trailers of the squash commit, the committer of each commit             |

The history of a project is the first-parent history of `main`.

Only Publish writes `main`. Each version has the previous tip as its only parent. The [version writer](../../crates/aula-git-server/src/publish.rs) keeps the draft id, source commit, reviewed base and publisher in Git trailers. A new draft can start from the source commit of a version because the source and its squash have the same tree.

Pushes can only advance a draft. Publish and Close retain its ref and record the head under an archive ref. A published draft is finished, as a merged branch: its work is in `main`, and a push to it is refused with the commands for a new draft. The work of a closed draft is not in `main`, so a push opens it again. The branch id stays taken even when the display name changes. This makes commit links stable for reviews. A commit is the newest one of only one draft or one version ([ADR 56](56-a-commit-has-one-draft-or-one-version.md)).

The pages of a project read the drafts, the versions and the commits from Git: a table of them could disagree with the repository. The database holds data outside Git work, including draft names, [people](65-two-access-levels.md) and [builds](39-cloud-build-states.md).

The narrators of a video are in its source. A change of them is a commit, like any other change.
