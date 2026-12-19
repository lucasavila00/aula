# ADR 31: The history of an aula-cloud project is `main` in git

## Decision

The history of a project is its git repository. The first-parent history of its `main` branch is the list of published versions. Nothing else records it: no D1 table, no other file.

- Only **Publish** writes `main`. A push to `main` is refused.
- Each publish adds exactly one commit to `main`, with the previous `main` as its only parent. `main` is a straight line: one commit for each published version.
- The message of that commit has a fixed shape: a title, then git trailers.

```
Add the doubling example

Draft: ana-doubling-example-1219
Source: 3f2a9c1e…
Published-by: ana@acme.com
Aula: 0.41.0
Squashed: 1a2b3c4… Narration: the example
```

- One parser (in `aula-cloud-core`) reads each commit of `main` into a typed `Version`, and one writer makes the message from a `Version`. Every reader of the history reads `Version`s: the History tab, the base of a publish and of a draft diff, `list`, the top bar of a video.
- A cache may keep what the app reads of git (the refs, the parsed `Version`s), so that a page does not query git. It is only a cache: a miss reads git, and git wins.

### Git only grows

- No ref is deleted, and no ref moves back. The guard of `/git/` refuses a force push, a deletion, and a ref that is not a draft (`refs/heads/…`).
- Drafts merge; they never rebase. To take new commits of `main`, a draft merges `main`.
- **Publish** and **Close** end a draft with an archive ref at its head: `refs/archive/<draft>/published-<n>` or `refs/archive/<draft>/closed-<unix seconds>`. The draft keeps its own ref. A new push to it opens it again.
- A draft name stays taken forever. A push of other history to a taken name is refused. Each person names a draft with their name, what it changes and the date: `lucas-video-01-edit-1219`.

## Why

The history already lives in git: each published version is a commit, and git keeps it, moves it and copies it with the repository. A second record (a table of deployments, of heads or of reviews) can disagree with git, and then the app must decide which one is true. With one record, there is nothing to reconcile.

A plain git log is not enough to read: a merge commit or a run of small commits says nothing about who published, or which draft it came from. One squash commit with fixed trailers holds that, in git, in a shape the app parses. The parser makes the shape a contract: a commit of `main` that it refuses is a defect of the app, never data to work around.

The `Source` trailer also gives the base of a later publish of the same draft. Git's own merge base (the old `main`) makes a draft conflict with its own earlier squash.

Git that only grows keeps every hash. A link to a commit, a `Source` or a `Squashed` line of an old version still names a commit that the repository has.

## Consequences

- `main` must never get a commit that the app did not write. The refusal of a push to `main` is part of this decision.
- A clone of the repository has the whole history, with who published each version and the commits of each draft.
- A change to the trailers is a change to the parser, its writer and this ADR together.
- Two people who pick the same draft name collide: the second push is refused, and that person pushes to a new name.
