# ADR 78: A run makes a build or a download

A person asks for a build or for a download. A run is one try to make it, as a run of GitHub Actions. This ADR has the words, and what belongs to each one.

## The words

| Word | Meaning | Table |
| --- | --- | --- |
| **Build** | The site of one commit. It has a number, and its site when a run passed. | `builds` |
| **Download** | The MP4 file of one video, with its options. It has a number, and its file when a run passed. | `downloads` |
| **Task** | A build or a download: what somebody wants. Only the code uses this word. A person and an agent read "build" or "download". | `tasks` |
| **Run** | One try to do a task. It has a number, starts, ends and has a log. | `runs` |

These words are the same in the tables, the types, the MCP tools, the pages, the errors and the docs. Each thing has only one word. aula-cloud does not use the word "job": it has too many meanings.

## The rules

1. **A run starts, ends and has a log.** It also has a state, its steps and its errors. It does not say what it makes. The task has the input, and a run that passes writes the result to the row of its task. A run that does not pass writes no result.
2. **Nobody retries a run.** Retry makes a new run of the same task: the run has a new number, and the build or the download keeps its number. The page of a run and the tool `retry` take the number of a run only to find its task. Stop is for a run.
3. **A task has at most one run that is not ended.** An equal request finds the same task.
4. **A stop of the server is no end of the task.** The queue makes a new run of the same task, for a build and for a download.
5. **The queue knows only tasks and runs.** The queue, retry, stop, the limits, the log and the new run after a stop of the server are one code. Only the work of a task is different for each kind. The kinds are one enum.

**Example:** an agent asks for an MP4 file, and the first run fails.

| Call | Answer |
| --- | --- |
| `export` with the video | download 123, run 456 |
| `run` with 456 | failed, and the log |
| `retry` with run 456 | download 123, run 457 |
| `download` with 123 | the link, when run 457 passed |

## A new kind

A test or a deploy is a new kind of task, with a table for its input and its result. It gets retry, stop, the log and the new run after a stop of the server with no new code.

[ADR 39](39-cloud-build-states.md) has the states of a run and the queue.
