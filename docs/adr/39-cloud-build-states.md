# ADR 39. One function makes a build, and one queue owns its row

In this page, "the server" is the git + build server ([ADR 46](46-cloud-server.md)): it runs the queue and the builds.

A push and Retry make a build, and Publish copies one. An error must leave a commit that a person can retry. A crash or a stop of the server must lose no build.

## One function

A build is one row of the database and one function. The function makes the site, makes the audio that is not stored, and passes. It has no stored parts: a build that ends before it passes gives no links.

Retry creates a new build for the same commit when its newest build has ended, and runs the function from the start. It makes only what is not stored. The person who retries pays for one start. A failed retry leaves the links of the latest passed build intact.

**Retry** in the web app answers when the build has its row. The page then shows the running build, and loads its data again until the build ends. The tool `retry` answers when the build ends, because an agent waits for the result.

**Stop** and **Restart** are for a build that waits or runs: [the stop by a person](#the-stop-by-a-person). **Move to top** is for a build that waits: it writes `moved_at` and the activity `buildMovedToTop`. **Stop** and **Move to top** also work on a build of an archived project.

Publish copies the result of the passed build to the squash commit, which has the same tree. It runs no build.

## The first build of a commit

Git has the commit before the database has its build, so the server can lose the build in between. Two functions do what follows, and each caller can call them again: a second call for the same commit makes no second build.

- `copy_from_git` writes the rows of a branch from git: the row of a draft, or the row of each version that has none, with the build of its draft. Nothing else writes these rows.
- `follow` calls `copy_from_git`, and then gives the head of a draft its first build.

| Caller | When | The person of the build of a draft |
| --- | --- | --- |
| A push | Directly after git has the commit | The person who pushed |
| The start of the server | For each branch whose rows are not those of git, and each draft whose head has no build | The person of the row of the draft. A row that the start writes for a new head has the person with the email that git has. With no person, there is no build, and the log says it. |
| Retry | When the head of a branch has no build | The person who retries |

Publish and Close move git and call `copy_from_git` in their own transaction. Publish calls it also when git refuses the publish: a version that lost its rows gets them then.

The person of a version is always the person with the email `Published-by` of git, whoever calls. `copy_from_git` writes the versions in their order, and stops at the first one that it cannot write. That version waits when nobody has the email, when the build of its draft is not there, or when another project has one of its link ids. The log says why.

One transaction writes the build and all that comes with it: the row of the version, the closed comments, the keys of the videos and the row of the activity. So a commit has all of them or none, and two calls at the same time make one build.

An older commit that has no build gets none.

## The states

Each change of a state says from which state it goes, so a late change does nothing.

| State | What happens next | Deadline |
| --- | --- | --- |
| queued | [The queue](#the-queue) starts it. | None |
| running | It runs the function. | 60 minutes |

A new row is `queued`, or `refused` when the person is over [the hourly limit](34-cloud-rate-limits.md#enforcement).

## The queue

The rows are the queue, and one task of the server, [the queue task](../../crates/aula-cloud-git-build/src/queue.rs), starts the builds. Its memory has only the tasks of the builds that run. So a build that waits keeps its place when the server stops.

A build with `moved_at` is before the others, the newest one first. The others go by `queued_at`: first in, first out.

The queue task looks at the rows each second, and at each end of a build. Nothing else tells it of a new row. Each look does this:

1. It ends each build whose lock expired.
2. While fewer than `buildsAtOnce` builds run, it starts the first build of the queue. A task uses its place until its end.

### The lock

A build that runs holds a lock in its row: a random token and a time. The rules and the numbers are those of [BullMQ](https://github.com/taskforcesh/bullmq).

| Moment | Rule |
| --- | --- |
| Take | One statement changes the row from `queued` to `running`, with a new token and a lock of 30 seconds. |
| Renew | Each second, one transaction sets the lock to 30 seconds from now, and writes the step and the new lines of [the log](../contracts/stored-data.md#build_log). |
| Each write of the task | It changes the row only if the row has the token. A task that lost its lock, or whose row ended, sees it in one second: it kills its processes, and writes nothing more. |
| The lock expired | The build ends as `stopped`, and the same transaction puts one new build of the commit at the top of the queue. |

This rule covers a crash, a `SIGKILL` and a task that ended in an unexpected way. A lock that is still valid is not taken: a new server waits 30 seconds at most for the builds of the old one.

The new build is for the same person. It does not count for their hourly limit (`by_queue`), and has no row in the activity. There is no new build in these cases:

- The lost build is already the new one of a lost build. A build that makes the server crash runs two times at most, and then a person retries.
- The project is archived.

BullMQ puts the same job back in the queue. aula makes a new build, because a build runs one time: its result and the id of its site never change.

### The stop by a person

Each person who is signed in can stop or restart a build that waits or runs. The buttons are on the page of the build and in the queue.

| Action | What one transaction does |
| --- | --- |
| **Stop** | It ends the row as `stopped`, with the person in `stopped_by`, and writes the activity `buildStopped`. |
| **Restart** | It does the same, and puts the next build of the commit in the queue, as Retry does. Over [the hourly limit](34-cloud-rate-limits.md#enforcement) of the person, it changes nothing, and the page says when to try again. |

- The row changes only when it is `queued` or `running`. So a build that passed stays passed, and a second stop does nothing.
- A stop is always a kill: the task of the build loses its row, and a narration does not end its sentences.
- A stopped build gives no build back to the hour of the person who pushed.
- Stop also works on a build of an archived project, because it has a place in the queue.
- An agent has no tool for this. `list` and `retry` tell it who stopped the build, and not to retry it unless the person asks.

### The stop of the server

When its server stops, a build that runs stops in this way:

| Step of the build | What happens |
| --- | --- |
| Narration | `aula narrate` gets `SIGTERM`. It starts no other sentence, and ends those that it started. The server stores them. After 20 seconds, the build stops without them. |
| Each other step | The build stops at once. |

On `SIGTERM` or `SIGINT`, the server does this:

1. The queue task starts no other build, and stops each build that runs. A narration keeps its lock during this time.
2. Each of these builds ends as `stopped`. The same transaction puts one new build of the commit at the top of the queue, as for a lost lock. A deploy is not a fault of the build, so there is a new build after each deploy.
3. A call of `retry` that waits for a build gets its answer: a build in the queue waits for the next server.

The next server has no lock to wait for, so it starts these builds at once. When the system kills the server before step 2, their locks expire.

### The processes

`git` and the aula program each lead a process group. At each end of a run (its end, a limit, a lost lock), [the build runner](../../crates/aula-cloud-build/README.md) sends `SIGKILL` to the group, so no process of a build stays. A file step runs in its own thread and ends by itself. The last one that uses the work folder removes it.

## The end

An ended build is passed, failed, refused or stopped. One statement writes the end and [the result](../contracts/stored-data.md#the-result-of-a-build), only when the row is `running` and has the token of the task: the first end stays. The same transaction writes the rows of the site and the last lines of the log. An ended row never changes.

The page of a build and the tool `retry` read the row each second until the build ends.
