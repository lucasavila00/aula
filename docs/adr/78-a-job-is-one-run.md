# ADR 78: A job is one run of a build or a download

A person asks for a build or for a download. A job is one try to make it, as a run of GitHub Actions. This ADR has the words, and what belongs to each one.

## The words

| Word | Meaning | Table |
| --- | --- | --- |
| **Build** | The site of one commit. It has a number, and its site when a job passed. | `builds` |
| **Download** | The MP4 file of one video, with its options. It has a number, and its file when a job passed. | `downloads` |
| **Task** | A build or a download: what somebody wants. Only the code uses this word. A person and an agent read "build" or "download". | `tasks` |
| **Job** | One run of a task. It has a number, starts, ends and has a log. | `jobs` |

These words are the same in the tables, the types, the MCP tools, the pages, the errors and the docs. Each thing has only one word: for example, the run of a build is a job, not a build.

## The rules

1. **A job starts, ends and has a log.** It also has a state, its steps and its errors. It does not say what it makes. The task has the input, and a job that passes writes the result to the row of its task. A job that does not pass writes no result.
2. **Retry is for a task, and stop is for a job.** Retry makes a new job of the same task, so the number of the build or the download stays the same.
3. **A task has at most one job that waits or runs.** An equal request finds the same task.
4. **A stop of the server is no end of the task.** The queue makes a new job of the same task, for a build and for a download.
5. **The job system knows only tasks and jobs.** The queue, retry, stop, the limits, the log and the restart are one code. Only the work of a task is different for each kind. The kinds are one enum.

**Example:** an agent asks for an MP4 file, and the first job fails.

| Call | Answer |
| --- | --- |
| `export` with the video | download 123, job 456 |
| `job` with 456 | failed, and the log |
| `retry` with 123 | download 123, job 457 |
| `download` with 123 | the link, when job 457 passed |

## A new kind

A test or a deploy is a new kind of task, with a table for its input and its result. It gets retry, stop, the log and the restart with no new code.

[ADR 39](39-cloud-build-states.md) has the states of a job and the queue.
