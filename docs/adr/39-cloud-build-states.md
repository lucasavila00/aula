# ADR 39. One function makes a build, and one queue owns its row

A push and Retry make a build, and Publish copies one. An error must leave a commit that a person can retry. A crash or a stop of the server must lose no build.

## One function

A build is one row of the database, one result file and one function. The function makes the site, makes the audio that is not stored, and passes. It has no stored parts: a build that ends before it passes gives no links.

Retry creates a new build for the same commit when its newest build has ended, and runs the function from the start. It makes only what is not stored. The person who retries pays for one start. A failed retry leaves the links of the latest passed build intact.

**Retry** in the web app answers when the build has its row. The page then shows the running build, and loads its data again until the build ends. The tool `retry` answers when the build ends, because an agent waits for the result.

Publish copies the result of the passed build to the squash commit, which has the same tree. It runs no build.

## The first build of a commit

Git has the commit before the database has its build, so the server can lose the build in between. One function, `follow`, does what follows a push or a publish of one branch. It does it only when the head of the branch has no build, so each caller can call it again.

| Caller | When | The person of the build |
| --- | --- | --- |
| A push and a publish | Directly after git has the commit | The person who pushed or published |
| The start of the server | For each branch whose head has no build | The person with the email that git has. With no such person, there is no build, and the log says it. |
| Retry | When the head of a branch has no build | The person who retries |

One transaction writes the build and all that comes with it: the name of the draft, the closed comments, the keys of the videos and the row of the activity. So a commit has all of them or none, and two calls at the same time make one build.

An older commit that has no build gets none.

## The states

Each change of a state says from which state it goes, so a late change does nothing.

| State | What happens next | Deadline |
| --- | --- | --- |
| queued | [The queue](#the-queue) starts it. | None |
| running | It runs the function. | 60 minutes |

A new row is `queued`, or `refused` when the person is over [the hourly limit](34-cloud-rate-limits.md#enforcement).

## The queue

The rows are the queue, and one task of the server, [the queue task](../../crates/aula-cloud-server/src/queue.rs), starts the builds. Its memory has only the tasks of the builds that run. So a stop of the server changes no row, and a build that waits keeps its place.

A build with `moved_at` is before the others, the newest one first. The others go by `queued_at`: first in, first out.

The queue task looks at the rows at the start of the server, at each new row, at each end of a build, and each 30 seconds. Each look does this:

1. It ends each build whose lock expired.
2. It stops each of its tasks that does not have the lock of its row, and waits for the end of the task.
3. While fewer than `buildsAtOnce` rows are `running`, it starts the first build of the queue.

### The lock

A build that runs holds a lock in its row: a random token and a time. The rules and the numbers are those of [BullMQ](https://github.com/taskforcesh/bullmq).

| Moment | Rule |
| --- | --- |
| Take | One statement changes the row from `queued` to `running`, with a new token and a lock of 30 seconds. |
| Renew | Each 15 seconds, the task sets the lock to 30 seconds from now. |
| Each write of the task | It changes the row only if the row has the token. A task that lost its lock stops, and writes nothing more. |
| The lock expired | The build ends as `stopped`, and the same transaction puts one new build of the commit at the top of the queue. |

One rule thus covers a crash, a `SIGKILL` and a task that ended in an unexpected way. A lock that is still valid is not taken: a new server waits 30 seconds at most for the builds of the old one.

The new build is for the same person. It does not count for their hourly limit, and has no row in the activity. There is no new build in these cases:

- The lost build is already the new one of a lost build. A build that makes the server crash runs two times at most, and then a person retries.
- The lost build has a result file. It gets the state of that result.
- The project is archived.

BullMQ puts the same job back in the queue. aula makes a new build, because a build runs one time: the file of its result and the id of its site never change.

### The processes

`git` and the aula program each lead a process group. At each end of a run (its end, a limit, a lost lock), [the build runner](../../crates/aula-cloud-build/README.md) sends `SIGKILL` to the group, so no process of a build stays. A file step runs in its own thread and ends by itself. The last one that uses the work folder removes it.

## The end

An ended build is passed, failed, refused or stopped. The result file is written one time, before the row ends. An ended row changes in one case only: its files are gone.

At its start, the server stops each build that passed and whose files are not in the volume `builds`. It does not build these commits again by itself: a person retries.
