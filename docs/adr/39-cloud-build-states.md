# ADR 39: One function makes a build, and the rows are the queue

A person can retry each failed commit, and a crash of the server loses no build.

## A build

A build is one row of the database and one function, which runs from the start to the end.

- A build that does not pass gives no links.
- **Retry** makes a new build of the same commit, and runs the function from the start. It makes only the files that are not stored. A failed retry leaves the links of the last passed build.
- **Publish** copies the result of the passed build of the draft. It runs no build.
- An ended build never changes.

## The first build of a commit

Git has a commit before the database has its build. So the server can stop between the two.

- `copy_from_git` writes the rows of a branch from git, and `follow` then gives the head of a draft its first build.
- Both can run again and make no second build. They run after a push, at the start of the server, and at a Retry of a commit with no build.
- One transaction writes a build and all that comes with it.

## The queue

The rows are the queue ([`queue.rs`](../../crates/aula-cloud-git-build/src/queue.rs)). No memory has a build that waits, so it keeps its place when the server stops.

- First in, first out. **Move to top** puts a build before the others.
- One task of the server starts a build when fewer than `buildsAtOnce` run.

### The lock

A build that runs has a lock in its row. A task writes to the row only while it has the lock.

## A build that the server stopped

When the server stops or crashes, its builds end as `stopped`. The same transaction puts one new build of the commit at the top of the queue, for the same person.

- After a crash there is one new build at most. So a build that makes the server crash runs two times, and then a person retries.
- An archived project gets no new build.

A server that gets `SIGTERM` lets a narration end the sentences that it started, for some seconds, and stores them. Each other step stops at once.

## The stop by a person

Each signed-in person can stop or restart a build that waits or runs.

- A stop is always a kill. **Restart** also puts a new build in the queue, for the person who asks.
- An agent has no tool for this.

`git` and aula each lead a process group. The server kills the group at each end of a build, so no process stays.
