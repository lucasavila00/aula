# ADR 31: Git owns the work of a project, and Postgres owns what people do about it

[Each fact has one source of truth](74-each-fact-has-one-source-of-truth.md). This ADR has the details for git and Postgres.

| Owner | Data |
| --- | --- |
| **Git** | The commits and the files. The head of each draft. That a draft is published or closed. Each version, with its title, source and publisher. All that the code of a video says, its narrators too. |
| **Postgres** | What people write or do in aula-cloud: the name of a draft, the issues, the threads, the people, the settings and the activity. Also the [builds](39-cloud-build-states.md) and their results. |

## What git keeps

[The contract of git](../contracts/git.md) has the refs and the message of a version.

- A **draft** is a branch other than `main`. Only Publish writes `main`: one squash commit for each version, so the first-parent history of `main` is the history of the project.
- A push, and [the merge of a new version](#a-new-version-in-the-open-drafts), can only add commits to a draft. No ref is ever deleted, and the id of a branch stays taken.
- A published draft is finished: a push to it is refused. A closed draft is not in `main`, so a push opens it again.
- The pages and the tools show the person that the server checked: the committer of a commit, and the publisher of a version.

## A new version in the open drafts

A draft can be published only when it has the newest version. aula-cloud merges a new version into an open draft by itself when the draft and `main` affect different videos.

> **A change affects a video when the video reaches a changed file through its imports.**

The start of a video is its entry in `aula.json`, with the values that it takes from its playlist and the project. The entry names the first modules, and [the graph](16-one-graph-of-the-files.md) has all the files that they reach. An import of a package reaches `package.json` and `package-lock.json`. A change of the entry affects the video too.

There are two diffs, each from the last version that the draft has: the changes of the draft, and the changes of `main`.

1. **No video is affected by both diffs, and git has no conflict**: aula-cloud merges `main` into the draft.
2. **Else**: aula-cloud does nothing. The agent merges `main`, and a person reviews the result.

| The draft changes | `main` changed | Result |
| --- | --- | --- |
| A chapter of video A | A chapter of video B. Both import the kit, and nobody changed it | Merged |
| A chapter of video A | A file of the kit that A reaches | Not merged |
| Chapter 1 of video A | Chapter 2 of video A | Not merged |
| Video A, which now imports `shared/lamp.ts` for the first time | `shared/lamp.ts` | Not merged |
| A new video C | A chapter of video B | Merged |
| A chapter of video A | A file of `notes/` | Merged: no video reaches it |
| A chapter of video A | `package.json` or `package-lock.json` | Not merged: each video imports packages |

- `aula build-cloud` writes the files and the entry of each video into its result. The server compares them, and reads no code.
- Three builds give the lists: that of the draft, that of the newest version, and that of the last version that the draft has. A video reaches a file when one of the three lists has it. With one of them missing, there is no merge.
- aula-cloud looks after each publish, for each open draft, and after each build of a draft that passed.
- The merge is a commit on the draft by the person who published the version. It is a new revision, and its build starts as for a push. When a push comes at the same time, only one of the two moves the draft.

## The copy of git in Postgres

Postgres has a copy of the facts that the lists need. [The contract of the stored data](../contracts/stored-data.md#drafts) says which columns are a copy.

- The pages read the drafts and the versions only from the copy.
- Only `copy_from_git` of the git + build server writes the copy, always from git. When the two are different, git is right.
- The server compares git with the copy at its start and then each minute, and copies what is different ([ADR 46](46-cloud-server.md#the-check-of-each-minute)).
