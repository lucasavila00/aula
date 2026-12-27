# ADR 39: One function does a job, and the rows are the queue

A person can retry each failed commit, and a crash of the server loses no build.

## A job

The git + build server runs jobs. A job is one row of the table `jobs` and one function, which runs from the start to the end.

- There are two kinds of job: a build, and the export of an MP4 file.
- `jobs` has what each job has: who asked for it, its place, its state, its step, its times and its log. The table of the kind has only the rest: `builds` has the commit and the site, and `exports` has the video and the options of the file.
- The queue does not know a kind. It gives the job to the code of its kind ([`jobs.rs`](../../crates/aula-cloud-git-build/src/jobs.rs)). The kinds are a list in the code, and there is no plug-in system.
- A job is `queued`, then `running`, and ends as `passed`, `failed`, `refused` or `stopped`. An ended job never changes.

## A build

- A build that does not pass gives no links.
- **Retry** makes a new build of the same commit, and runs the function from the start. It makes only the files that are not stored. It works when the newest build of the commit failed, stopped or was refused, or when the commit has no build. A build that passed is not made again: its files are in the bucket, and a new video is a new commit.
- **Publish** copies the result of the passed build of the draft. It runs no build.

## An export

- The program of the version that built the video makes the file (`aula export-cloud`), from the files of the build in the bucket. So it runs no code of the project.
- Equal requests have one job and one file, also from two commits with the same video. aula-cloud makes a file again only when it failed, was stopped or is expired. A request that failed stays as it is: a person asks again.
- After a stop of the server, the same request gets the next job.
- The hourly limit of the builds does not count it.

## The first build of a commit

Git has a commit before the database has its build. So the server can stop between the two.

- `copy_from_git` writes the rows of a branch from git, and `follow` then gives the head of a draft its first build.
- Both can run again and make no second build. They run after a push, in [the check of each minute](46-cloud-server.md#the-check-of-each-minute), and at a Retry of a commit with no build.
- One transaction writes a build and all that comes with it.

## The queue

The rows are the queue ([`queue.rs`](../../crates/aula-cloud-git-build/src/queue.rs)). No memory has a job that waits, so it keeps its place when the server stops.

- First in, first out, for all the kinds together. **Move to top** puts a job before the others.
- One task of the server, the queue task, starts a job when fewer than `buildsAtOnce` run.
- A job stops after 60 minutes.

A task writes to the rows of its job only while the job is `running`. So the first end stays, and after a stop by a person the task writes nothing more.

## A job that the server stopped

When the server stops, its jobs end as `stopped`. The same transaction puts one new job with the same work at the top of the queue, for the same person. For a build, it is the next build of the commit. For an export, the request points to the new job.

A step stops at once. The sentences that are complete stay in the volume `builds`, and the next build makes only the others.

### A lost job

One server has the queue ([ADR 46](46-cloud-server.md)). So a job that is `running` and has no task in the memory of this server is lost, for example after a crash. The queue task ends it in the same way.

- After a lost job there is one new job at most. So a build that makes the server crash runs two times, and then a person retries.
- An archived project gets no new job.

## The stop by a person

Each member of the organization of a project can stop or restart a build that waits or runs, and can stop an export.

- A stop is always a kill. **Restart** also puts a new build in the queue, for the person who asks.
- The agent of a member has the tools `stop` and `retry`. The build and the file show the person of the agent as the one who stopped them.

`git` and aula each lead a process group. The server kills the group at each end of a job, so no process stays.
