# ADR 39: One function does a job, and the rows are the queue

A person can retry each failed commit, and a crash of the server loses no build.

## A job

The git + build server runs jobs. A job is one row of the table `jobs` and one function, which runs from the start to the end. A person, an agent and the log of the server name it by its number.

- There are two kinds of job: a build, and the export of an MP4 file.
- `jobs` has what each job has: who asked for it, what it makes, its place, its state, its step, its times, its result and its log. The table of the kind has only the rest: `builds` has the commit and the site, and `exports` has the video and the options of the file.
- The queue does not know a kind. It gives the job to the code of its kind ([`jobs.rs`](../../crates/aula-cloud-git-build/src/jobs.rs)). The kinds are a list in the code, and there is no plug-in system.
- A job is `queued`, then `running`, and ends as `passed`, `failed`, `refused` or `stopped`. An ended job never changes.

## What a person or an agent does with a job

Each of these is one function for all the kinds ([`jobs.rs`](../../crates/aula-cloud-store/src/jobs.rs)). It only writes rows.

| Action | What it does |
| --- | --- |
| Ask | Gives the job that already makes the same, or makes a new one. Two equal requests at the same time have one job: the column `makes` says what a job makes, and a unique index lets only one job with that text wait or run. |
| Retry | Makes a new job that does the work of an ended job again. It works for the newest job that makes the thing, when its result is not there: the job failed, stopped or was refused, or its MP4 file is expired. |
| Stop | Ends a job that waits or runs. |
| Restart | Stop and Retry in one transaction. |
| Move to top | Puts a job that waits before the others. |

A number is easy to guess. So a job of a project that the person cannot read has the same answer as a job that does not exist.

## A build

- A build that does not pass gives no links.
- A commit gets one build. After it, only Retry makes another one. It runs the function from the start, and makes only the files that are not stored. A build that passed is not made again: its files are in the bucket, and a new video is a new commit.
- **Publish** copies the result of the passed build of the draft. It runs no build.

## An export

- The program of the version that built the video makes the file (`aula export-cloud`), from the files of the build in the bucket. So it runs no code of the project.
- Equal requests have one job and one file, also from two commits with the same video. When the job failed, was stopped, or its file is expired, a new request makes a new job, as Retry does.
- The hourly limit of the builds does not count it.

## The first build of a commit

Git has a commit before the database has its build. So the server can stop between the two.

- `copy_from_git` writes the rows of a branch from git, and `follow` then gives the head of a draft its first build.
- Both can run again and make no second build. They run after a push, in [the check of each minute](46-cloud-server.md#the-check-of-each-minute).
- One transaction writes a build and all that comes with it.

## The queue

The rows are the queue ([`queue.rs`](../../crates/aula-cloud-git-build/src/queue.rs)). No memory has a job that waits, so it keeps its place when the server stops.

- First in, first out, for all the kinds together.
- One task of the server, the queue task, starts a job when fewer than `buildsAtOnce` run.
- A job stops after 60 minutes.

A task writes to the rows of its job only while the job is `running`. So the first end stays, and after a stop by a person the task writes nothing more.

## A job that the server stopped

When the server stops, its jobs end as `stopped`. The same transaction puts one new job with the same work at the top of the queue, for the same person. The new row names the stopped job in `retry_of`.

A step stops at once. The sentences that are complete stay in the volume `builds`, and the next build makes only the others.

### A lost job

One server has the queue ([ADR 46](46-cloud-server.md)). So a job that is `running` and has no task in the memory of this server is lost, for example after a crash. The queue task ends it in the same way.

- After a lost job there is one new job at most. So a build that makes the server crash runs two times, and then a person retries.
- An archived project gets no new job.

## The stop by a person

Each member of the organization of a project can stop a job that waits or runs.

- A stop is always a kill. **Restart** also puts a new job in the queue, for the person who asks.
- The agent of a member has the tools `stop` and `retry`. The job shows the person of the agent as the one who stopped it.

`git` and aula each lead a process group. The server kills the group at each end of a job, so no process stays.
