# ADR 39: Each job of aula-cloud that is not ended has one owner and one deadline

## Context

A build of aula-cloud starts in three places: the git proxy accepts a push, Artifacts sends its push event to the Workflow `Build`, and the Workflow asks the Durable Object `Job` of the job to run it. A person or an agent can also retry a job, and Publish can build the merge of a draft.

Before this decision, the proxy, the Workflow, Retry and Publish each wrote the row of a job in D1, and only a run in a `Job` had a hold with an alarm. Thus a job could stay `waiting` or `running` forever:

| Case | Result |
| --- | --- |
| The push event is lost, late, or the trigger is missing after a deploy | The job stays `waiting`. Retry is hidden, and only a new push builds the commit. |
| A stop between the row of a Retry and the call of its `Job` | The job stays `waiting`. |
| A run that hangs in a live instance | The alarm keeps its hold and its slot forever. |
| A late write of a run | It can change an ended job: `passed` can become `failed`. |

## Decision

The Durable Object `Job` whose name is the job id owns its job. Only the `Job` writes the row of its job. The proxy, the Workflow and Retry call the `Job` (`accept`, `start`, `run`).

1. The `Job` writes its hold (`hold.ts`: the job, the deadline `until`, and whether a run took the job) with its alarm, before it writes the row. Thus a row that is not ended always has a hold and an alarm.
2. Each state that is not ended has one deadline. The alarm runs each minute. It writes `stopped` when the time is after `until`, or when a run took the job and no run is in the instance (a deploy, a crash). It then stops the Container and releases the slot of the gate.
3. The alarm sets the next alarm before it does its work. An alarm that throws does not leave a hold with no alarm.
4. Each write of a state is one `UPDATE … WHERE id = ? AND state = <from>`. A write that changes no row does nothing more.
5. The result goes to R2 first (written one time, ADR 33), then the row follows it. An end that finds a result in R2 ends the row with that result, not with `stopped`.
6. The app does not start a job again by itself. A person or an agent calls Retry.

### States

| State | Meaning | Deadline |
| --- | --- | --- |
| `accepted` | The app accepted the job (a push, or a Retry) and wrote its row. No run has it. | 2 minutes |
| `queued` | The run of its `Job` has it. It waits for a slot of `buildsAtOnce`. | 60 minutes |
| `running` | It has a slot. Its Container starts or runs. | 60 minutes |
| `passed` | Ended. It has a site. | — |
| `failed` | Ended. The video or the repository is wrong. | — |
| `refused` | Ended. Over `buildsPerPersonPerHour` ([ADR 34](34-cloud-rate-limits.md)). | — |
| `stopped` | Ended. No result, and the cause is the install: it did not start, its run stopped, or it passed its deadline. `error` gives the cause. | — |

A commit with no job is not a state of a job: the pages show it as "not built".

### Transitions

| From | Event | To |
| --- | --- | --- |
| no job | The proxy or the push event calls `accept` of the job 1 of the commit | `accepted` |
| ended (the newest job of the commit) | Retry calls `start` of the job `n + 1`, which runs it in the same call | `accepted` |
| `accepted` | `run`, under `buildsPerPersonPerHour` | `queued` (writes `queued_at`) |
| `accepted` | `run`, over `buildsPerPersonPerHour` | `refused` |
| `queued` | The gate gives a slot | `running` |
| `running` | The run returns a site, errors, or throws | `passed`, `failed` or `stopped` |
| `accepted`, `queued`, `running` | The alarm, at the deadline or with no run in the instance | `stopped`, or the state of the result in R2 |
| `passed`, `failed`, `refused`, `stopped` | Anything | no change |

The job of the merge of a publish is made `running` after its hold has the job id: its run has the slot and the Container at that time. The copy of a publish with the same tree is made `passed` in one statement, after its result is in R2.

### Invariants

| # | Invariant | What keeps it |
| --- | --- | --- |
| 1 | An ended job never changes. | Each write has `WHERE state = <from>`. A step is written only `WHERE state = 'running'`. |
| 2 | A job that is not ended has a hold with an alarm. It ends in 2, 60 or 60 minutes at most (plus 1 minute of alarm). | Decision 1 to 3. |
| 3 | A commit has at most one job that is not ended. | The guard of `accept` and `start` in one `INSERT`, and the unique index on `n`. |
| 4 | At most `buildsAtOnce` Containers run. | A job starts its Container only with a slot. The alarm stops the Container before it releases the slot. A run whose hold ended starts no Container. |
| 5 | The result in R2 is written one time, and the row follows it. | Decision 5. |
| 6 | `buildsPerPersonPerHour` counts only the jobs that started. | The count uses `queued_at`. |

### Deadlines

| Deadline | Why |
| --- | --- |
| `accepted`: 2 minutes | A push event comes in seconds. Two minutes is long for a person who waits, and short enough to see a lost event. |
| `queued`: 60 minutes | A queue of `buildsAtOnce` builds of a few minutes each ends in this time. A longer wait is an install that is stuck. |
| `running`: 60 minutes | `aula build` can take 2 × 15 minutes, with `npm ci` and the store of the site. |

The Workflow step `build` waits for the run of the job, so its timeout (125 minutes) is longer than the three deadlines. The deadlines end a job, not the Workflow.

## Rejected

| Option | Why not |
| --- | --- |
| A clock rule in the readers ("`waiting` for more than 2 minutes is stopped") | Each reader (the pages, `list`, `publish`, Retry) must have the same rule, and the row still says `waiting`. The gate slot of the job is not released. |
| A cron or a queue that sweeps the jobs | A second owner of the rows, and one more binding to deploy. The `Job` already has storage and an alarm. |
| A setting for the deadlines | Nothing must vary between installs (AGENTS.md: hard-wire good defaults). |
| A new end state for "did not start" | The person does the same thing for each cause: Retry. `error` gives the cause. |
| An automatic retry | A commit could get two builds, and a build that fails because of its code would run again and again. |

## Consequences

- `waiting` and `started_at` are gone. `accepted`, `queued`, `created_at` and `queued_at` are new. An install of an older release is deleted and deployed again ([ADR 27](27-cloud-reset-before-v1.md)).
- The pages and `list` show "not started", "in the queue", "the build stopped" with Retry, and "not built" for a commit with no job.
- A push event that comes after its job stopped does nothing: Retry is the one way to build the commit again.
- The holds are in the storage of the Worker's Durable Objects. If the Worker is deleted and D1 is kept, the rows that are not ended stay so: delete D1 with the Worker.
