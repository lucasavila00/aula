# ADR 56: a commit belongs to one draft or to one version

## Decision

The newest commit of a push belongs to its draft, and to no other draft. The commit of a version belongs to that version, and to no draft.

aula-cloud refuses a push that would break this rule. The refusal says what to do:

```text
This commit is already in the draft "Homework chapter" (ana-homework-1219).
Make a commit first, then push the new draft.
```

**All other code assumes that two drafts never have the same newest commit.** It has no code for this case: no choice, no list and no check. Only the push checks.

## Which commits count

| The newest commit of the push | The push |
| --- | --- |
| Is the newest commit of another draft, open, closed or published | Is refused |
| Was the newest commit of an earlier push to another draft | Is refused |
| Is the commit of a version on `main` | Is refused |
| Came in the middle of a push to another draft, and was never the newest one | Passes, because it has no build and no link |
| Is new | Passes |

## Why

- The link of a video has the commit, not the draft. With two drafts at one commit, aula-cloud cannot know which draft the link is from, and it can open the wrong one.
- A second draft with no change of its own has no use. It is simpler to refuse it than to handle it on each page.

## The tradeoff

A person cannot push an empty copy of a draft, for example to reserve a name. They make one commit first.

## Consequences

- The page of a video, the card in a chat and each other place get the draft from the build of the commit.
- Git has only the newest commit that a draft has now. The builds have each commit that was the newest one of a push, so the push reads them from the database. Git stays the only ledger of the work ([ADR 31](31-cloud-git-is-the-only-ledger.md)).
- The pushes to one project run one at a time. Of two pushes with the same commit, one passes and the other is refused.
- A published draft can get a commit during its publish. This commit belongs to the published draft. The next commit on it can start a new draft.
