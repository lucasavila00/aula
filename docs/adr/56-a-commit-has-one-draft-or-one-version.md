# ADR 56: A commit belongs to one draft or to one version

The newest commit of a push belongs to its draft, and to no other draft. The commit of a version belongs to that version, and to no draft.

**Only the push checks this. All other code assumes it**, and has no choice, no list and no check for two drafts with one commit.

- aula-cloud refuses a push whose newest commit is a version, or is or was the newest commit of another draft. [The contract of git](../contracts/git.md) has the check.
- The table [`revisions`](../contracts/stored-data.md#revisions) says which draft has a commit. It has a commit one time in a project, so the database refuses a second draft.
- A commit that was only in the middle of a push has no build and no link, so another draft can have it.
- The pushes to one project run one at a time.

A build has its commit and one draft or version. With two drafts at one commit, the page of the commit could open the wrong one.
