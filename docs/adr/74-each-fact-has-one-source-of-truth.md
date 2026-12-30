# ADR 74: Each fact has one source of truth, in the place that fits it

aula-cloud has three places for data: git, the bucket and Postgres.

## The rules

1. **Each fact has one source of truth.** When two places are different, the source of truth is right.
2. **Normally there is no copy.** A copy is a cache, and it is there only because the source is too slow for the page or the request that needs the fact.
3. **Each kind of data is in the place that fits it.**

| Place | It is the source of truth for |
| --- | --- |
| **Git** | The source of the videos and its history: the commits, the branches and their heads. [ADR 31](31-cloud-git-owns-the-work.md) has the details. |
| **The bucket** | Files that never change: all that a build makes, the log of a build that ended, and the files of the web app |
| **Postgres** | What people and the servers do: the projects, the people, the issues, the comments, the settings, the queue and the states of its runs |

## A cache

- We can delete it and make it again from its source.
- It can be late. About 2 seconds is good: for example, a page shows the new head of a branch 2 seconds after the push.
- The next update repairs it when the server stops between the two writes. The copy of git also has [the check of each minute](46-cloud-server.md#the-check-of-each-minute).
- The contract of the data gives its source, and why the source is too slow.

**Example:** each page of a project shows the heads of its branches. To ask git at each request is too slow, so Postgres has a copy of them.

## Static files are not in Postgres

A row in Postgres costs more than an object in the bucket: each backup writes it again, and it makes the database larger forever. A file that never changes gets nothing for that cost. So Postgres has only the facts of a file that a page searches or lists, and the hash of the file.

| Postgres has a copy of | Why the file is too slow |
| --- | --- |
| The number of warnings and the first error of a build | The lists of builds show them for each row. |
| What a version changes, in one line | The tab History shows it for each version. |

A page reads the other facts of a build from its files. The frontend server keeps in its memory at most 64 MB of the files that it read: a file never changes, so this copy is never old.

Fast is not a reason alone. The question is: does a person see that the page is slow without the copy?
