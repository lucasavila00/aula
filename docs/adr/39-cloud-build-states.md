# ADR 39: One function does a run, and the rows are the queue

A person can retry each failed commit, and a crash of the server loses no build.

[ADR 78](78-a-run-makes-a-build-or-a-download.md) has the words: a build or a download is a task, and a run is one try to make it.

## A run

A run is one row of the table `runs`. While it runs, it also has one task in the memory of the server, which does its work from the start to the end.

- `runs` has what each run has: who asked for it, its place, its state, its step, its times, its report and its log. The input and the result are in the table of the task.
- The queue does not know a kind. It gives the work to the code of the kind ([`tasks.rs`](../../crates/aula-cloud-git-build/src/tasks.rs)). The kinds are one enum, and there is no plug-in system.
- A run is `queued`, then `running`, and ends as `passed`, `failed` or `stopped`. An ended run never changes.

## What a person or an agent does

Each of these is one function for all the kinds, in [`tasks.rs`](../../crates/aula-cloud-store/src/tasks.rs) and [`runs.rs`](../../crates/aula-cloud-store/src/runs.rs). It only writes rows.

| Action | What it does |
| --- | --- |
| Ask | Finds the task, or makes it. It starts a run when the task has no run that waits or runs, and a new request needs one. Two equal requests at the same time have one task and one run: the column `key` says what a task is, and it is unique. |
| Retry | Starts a new run of a task. It works when no run of the task waits or runs, and the result is not there: the last run failed or stopped, or the MP4 file is expired. |
| Stop | Ends a run that waits or runs. |
| Move to top | Puts a run that waits before the others. |

There is one way for each thing. To do a run again from its start, stop it and then retry.

A number is easy to guess. So a run or a download of a project that the person cannot read has the same answer as one that does not exist.

## A build

- A build has links when a run of it passed.
- A commit has one build. A push gives it the first run. After it, only Retry starts another one. A run starts from the beginning, and makes only the files that are not stored. A build with a site gets no more runs: its files are in the bucket, and a new video is a new commit.
- **Publish** makes no build and no run. The new commit of `main` has the files of the head of the draft (`source` of the version). So the build of that head is the build of the version.

## A download

- The program of the version that built the video makes the file (`aula export-cloud`), from the files of the build in the bucket. So it runs no code of the project.
- Equal requests have one download and one file, also from two commits with the same video. When the last run did not pass, or the file is expired, a new request starts a new run of the same download.
- The hourly limit of the builds does not count its runs.

## The first run of a build

Git has a commit before the database has its build. So the server can stop between the two.

- `copy_from_git` writes the rows of a branch from git, and `follow` then asks for the build of the head of a draft.
- Both can run again and make no second build. They run after a push, in [the check of each minute](46-cloud-server.md#the-check-of-each-minute).
- One transaction writes a task, its first run and all that comes with them.

## The queue

The rows are the queue ([`queue.rs`](../../crates/aula-cloud-git-build/src/queue.rs)). No memory has a run that waits, so it keeps its place when the server stops.

- First in, first out, for all the kinds together.
- A run stops after 60 minutes.

One function, `reconcile`, compares the rows with the tasks of the server, and does what is missing. It runs at the start of the server, at the end of each run, and each second. It makes these true, in this order:

| What must be true | What it does when it is not |
| --- | --- |
| The row of a run that works has its step and its new lines. | It writes them. |
| A task works only while its row is `running`. | A person stopped the run: it ends the task, which kills its programs. |
| Each row that is `running` has a task. | It ends the run as [lost](#a-lost-run). |
| `buildsAtOnce` runs work, or no run waits. | It starts the run with the place 1. A server that stops starts no run. A task that a person stopped keeps its place until its end. |
| The log of a run that ended is in the bucket. | It moves the log. |

Each step reads what is true now. So the server can stop at any point, and the next `reconcile` does the rest. An error of one run does not stop the others: the server writes it to its log, and the next `reconcile` tries again.

The task of a run writes no row of the queue. It gives back how it ended, and `end` ([`running.rs`](../../crates/aula-cloud-git-build/src/running.rs)) writes the result, the end, the last lines of the log and the next run in one transaction. `end` changes only a row that is `running`. So the first end stays.

## A run that the server stopped

When the server stops, its runs end as `stopped`. The same transaction puts one new run of the same task at the top of the queue, for the same person. The column `by_server` marks it.

A step stops at once. The sentences that are complete stay in the volume `builds`, and the next run makes only the others.

### A lost run

One server has the queue ([ADR 46](46-cloud-server.md)). So a run that is `running` and that this server does not know in its memory is lost. The queue ends it in the same way. A run is lost after a crash of the server, after a panic of its task, and when its end could not be written.

- After a lost run there is one new run at most. So a build that makes the server crash runs two times, and then a person retries.
- An archived project gets no new run.

## The stop by a person

Each member of the organization of a project can stop a run that waits or runs.

- A stop is always a kill.
- The agent of a member has the tools `stop` and `retry`. The run shows the person of the agent as the one who stopped it.

`git` and aula each lead a process group. The server kills the group at each end of a run, so no process stays.
