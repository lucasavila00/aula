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

What is not git work can live elsewhere: the builds of a commit (derived from it, and rebuilt from it), the preferences of a person, comments on a draft, and the name of a draft. A draft is a branch with a name: the branch is its id in git, and the name is what people read. The name lives in the D1 table `drafts` (`repository`, `branch`, `name`), not in git: a rename changes no ref. The first push of a branch names the draft from the subject of its first new commit; a person renames it on the draft page. A draft that has no row shows its branch as its name. Publish takes no title: the title of the version is the name of the draft at publish time. A cache may keep what the app reads of git, so a page does not query git. It is only a cache: a miss reads git, and git wins.

- Only **Publish** writes `main`. A push to `main` is refused.
- Git is append-only. No ref is ever deleted, and a ref moves only forward. A force push or a push that deletes a ref is refused on every branch.
- A draft takes `main` by a merge, never a rebase. Publish (which also accepts the draft) and Close each append an archive ref at the draft's head (`refs/archive/<draft>/published-<version>`, `closed-<time>`); Publish also appends the squash commit to `main`. The draft's own ref does not move. A draft is open when no archive ref points at its head.
- A draft's ref stays forever, so its branch id stays taken. Branch ids start with the person's name and a date (`lucas-video-01-edit-1219`). A draft's name can change at any time; the branch id cannot.
- Each publish adds exactly one commit to `main`, with the previous `main` as its only parent. `main` is a straight line: one commit for each published version.
- The message of that commit has a fixed shape: the title (the name of the draft at publish time), then git trailers. The `Draft` trailer is the branch id, not the name.

```
Add the doubling example

Draft: doubling-example
Source: 3f2a9c1e…
Published-by: ana@acme.com
Aula: 0.41.0
Squashed: 1a2b3c4 Narration: the example
```

- One parser (in `aula-cloud-core`) reads each commit of `main` into a typed `Version`, and one writer makes the message from a `Version`. Every reader of the history reads `Version`s: the History tab, the merge base of a publish, `list`, the review pages.

## Why

The work already lives in git: each published version is a commit, each draft a ref, and git keeps them and copies them with the repository. A second record (a table of deployments, a log of publishes) can disagree with git, and then the app must decide which one is true. With one ledger, there is nothing to reconcile, and a clone holds the whole story.

The ledger is append-only, like any ledger: nothing is deleted or rewritten, so what happened stays what happened. That makes every commit id a stable address. The app, its links (`/r/<project>/@<commit>/…`), comments, reviews and the trailers of later versions can name any old commit, and it stays there with its build, forever.

A plain git log is not enough to read: a merge commit or a run of small commits says nothing about who published (and so accepted) it, or which draft it came from. One squash commit with fixed trailers holds that, in git, in a shape the app parses. The parser makes the shape a contract: a commit of `main` that it refuses is a defect of the app, never data to work around.

The `Source` trailer also gives the merge base of a later publish of the same draft. Git's own merge base (the old `main`) makes a draft conflict with its own earlier squash.

## Consequences

- `main` must never get a commit that the app did not write. The refusal of a push to `main`, and of any force push, is part of this decision.
- Every commit that ever existed in a project stays reachable from a ref, so any commit id that the app, a link, a comment or a trailer names keeps working. A reviewed commit never disappears.
- A clone of the repository has the whole history, with who published each version.
- A change to the trailers is a change to the parser, its writer and this ADR together.

Narrator choices for a built site are host data. Changing them does not write a commit. A new commit uses its own narrator defaults.
