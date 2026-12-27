# ADR 39: One function makes a build, and the rows are the queue

A person can retry each failed commit, and a crash of the server loses no build.

## A build

A build is one row of the database and one function, which runs from the start to the end.

- A build that does not pass gives no links.
- **Retry** makes a new build of the same commit, and runs the function from the start. It makes only the files that are not stored. A failed retry leaves the links of the last passed build.
- **Publish** copies the result of the passed build of the draft. It runs no build.
- A build is `queued`, then `running`, and ends as `passed`, `failed`, `refused` or `stopped`. An ended build never changes.

## The first build of a commit

Git has a commit before the database has its build. So the server can stop between the two.

- `copy_from_git` writes the rows of a branch from git, and `follow` then gives the head of a draft its first build.
- Both can run again and make no second build. They run after a push, in [the check of each minute](46-cloud-server.md#the-check-of-each-minute), and at a Retry of a commit with no build.
- One transaction writes a build and all that comes with it.

## The queue

The rows are the queue ([`queue.rs`](../../crates/aula-cloud-git-build/src/queue.rs)). No memory has a build that waits, so it keeps its place when the server stops.

- First in, first out. **Move to top** puts a build before the others.
- One task of the server, the queue task, starts a build when fewer than `buildsAtOnce` run.

A task writes to the row of its build only while the row is `running`. So the first end stays, and after a stop by a person the task writes nothing more.

## A build that the server stopped

When the server stops, its builds end as `stopped`. The same transaction puts one new build of the commit at the top of the queue, for the same person.

A step stops at once. The sentences that are complete stay in the volume `builds`, and the next build makes only the others.

### A lost build

One server has the queue ([ADR 46](46-cloud-server.md)). So a row that is `running` and has no task in the memory of this server is lost, for example after a crash. The queue task ends it in the same way.

- After a lost build there is one new build at most. So a build that makes the server crash runs two times, and then a person retries.
- An archived project gets no new build.

## The stop by a person

Each signed-in person can stop or restart a build that waits or runs.

- A stop is always a kill. **Restart** also puts a new build in the queue, for the person who asks.
- An agent has no tool for this.

`git` and aula each lead a process group. The server kills the group at each end of a build, so no process stays.
