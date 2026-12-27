# ADR 31: Git owns the work of a project, and Postgres owns what people do about it

[Each fact has one source of truth](74-each-fact-has-one-source-of-truth.md). This ADR has the details for git and Postgres.

| Owner | Data |
| --- | --- |
| **Git** | The commits and the files. The head of each draft. That a draft is published or closed. Each version, with its title, source and publisher. All that the code of a video says, its narrators too. |
| **Postgres** | What people write or do in aula-cloud: the name of a draft, the comments, the threads, the people, the settings and the activity. Also the [builds](39-cloud-build-states.md) and their results. |

## What git keeps

[The contract of git](../contracts/git.md) has the refs and the message of a version.

- A **draft** is a branch other than `main`. Only Publish writes `main`: one squash commit for each version, so the first-parent history of `main` is the history of the project.
- A push can only add commits to a draft. No ref is ever deleted, and the id of a branch stays taken.
- A published draft is finished: a push to it is refused. A closed draft is not in `main`, so a push opens it again.
- The pages and the tools show the person that the server checked: the committer of a commit, and the publisher of a version.

## The copy of git in Postgres

Postgres has a copy of the facts that the lists need. [The contract of the stored data](../contracts/stored-data.md#drafts) says which columns are a copy.

- The pages read the drafts and the versions only from the copy.
- Only `copy_from_git` of the git + build server writes the copy, always from git. When the two are different, git is right.
- The server compares git with the copy at its start and then each minute, and copies what is different ([ADR 46](46-cloud-server.md#the-check-of-each-minute)).
