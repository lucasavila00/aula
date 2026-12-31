# ADR 56: A commit has one build, and any number of drafts

A commit is a snapshot of the code: the same commit always gives the same videos. So a commit has one build, and each draft with this commit uses it.

- **A build knows its commit, and no draft.** [The revisions](../contracts/stored-data.md#revisions) say which drafts have the commit.
- **The push of a second draft with the same commit starts no build.** Its links work at once, or when the build that runs passes.
- **A close or a publish of one draft changes nothing for the others.** Each draft has its own comments and its own links, and the page of a commit has the branch in its address.
- **A stop or a retry of the build is for each draft that has the commit.**
- **The commit of a version is in no draft.** aula-cloud refuses a push whose newest commit is a commit of `main` ([the contract of git](../contracts/git.md#a-push)).
