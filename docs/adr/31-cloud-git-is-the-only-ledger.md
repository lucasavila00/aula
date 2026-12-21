# ADR 31: Git is the only ledger of what happens in an aula-cloud project

## Decision

Git is the only record of what people and agents did in a project: each draft, each push, each publish, each close. The app keeps no other history of git work: no table of deployments, of publishes, of closed drafts or of branch moves.

| Activity        | Where git records it                                                        |
| --------------- | --------------------------------------------------------------------------- |
| Work on a draft | The commits of `refs/heads/<draft>`                                         |
| A publish       | One squash commit on `main`, and `refs/archive/<draft>/published-<version>` |
| A close         | `refs/archive/<draft>/closed-<unix seconds>`                                |
| Who did it      | The trailers of the squash commit, the committer of each commit             |

The history of a project is the first-parent history of `main`.

Only Publish writes `main`. Each version has the previous tip as its only parent. The [version writer and parser](../../packages/aula-cloud-core/src/version.ts) keep the draft id, source commit and publisher in Git trailers. The source commit supplies the merge base for a later publish of the same draft. Using only the common ancestor in Git could make the draft conflict with its own squash.

Pushes can only advance a draft. Publish and Close retain its ref and record the head under an archive ref. The branch id stays taken even when the display name changes. This makes commit links stable for reviews.

The [ref cache](../../packages/aula-cloud-worker/src/cache.ts) reads Git on a miss. A separate history table could disagree with the repository. D1 holds data outside Git work, including draft names, preferences and [pipelines](39-cloud-pipeline-states.md).

Narrator choices for a built site are host data. Changing them does not write a commit. A new commit uses its own narrator defaults.
