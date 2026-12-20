# ADR 34: Limit what a person and an agent start in aula-cloud

## Context

An install pays for each build: a Container, the narration and the export of a video. A loop of pushes starts a build for each commit. There was no limit on the builds, the write tokens of `remote` or the MCP tool calls of one person, and no limit on the builds that run at once in an install.

## Decision

Each install sets its limits in the required field `limits` of `aula-cloud.jsonc`. There is no default: `npx aula-cloud wrangler` refuses a config without `limits`, or with a field missing, zero or not a whole number, and names the field.

| Field | Limits |
| --- | --- |
| `buildsPerPersonPerHour` | The builds that one person's pushes and retries start in one hour |
| `buildsAtOnce` | The builds that run at once in the install; a new build waits for a free one |
| `tokensPerPersonPerHour` | The write tokens that `remote` gives one person in one hour |
| `toolCallsPerPersonPerHour` | The MCP tool calls of one person in one hour |

- **Builds.** The Workflow `Build` takes the email of the pusher from the committer of the pushed commit. A manual retry keeps the email of the person who retries it. The D1 row of each build job keeps that email (`pushed_by`) and the time of the start, the push time for a push build (`started_at`): a push or retry over `buildsPerPersonPerHour` is refused before it starts a Container. Its row and its R2 job have the state `refused` and the message with the time to push a new commit. A refused build is not built later by itself; a new push or retry starts a new build. The message goes through the same pages and `list` line as a failed build.
- **Builds at once.** The Durable Object `BuildGate` holds the active build keys of the install, in its storage. A build asks it for a slot and waits in FIFO order when `buildsAtOnce` builds run; it releases the slot when the build ends. A job whose Durable Object stops in its run (a deploy, a crash) cannot release its slot: while it runs, the Job keeps a hold in its storage and an alarm each minute. The alarm of a new instance of the Job finds the hold with no run: it ends the job as `stopped`, stops its Container and releases its slot or its place in the queue. A live run never loses its slot, so no more than `buildsAtOnce` builds run. A base build that a running build starts uses its parent's slot. There is no separate queue of refused builds and no retry of one.
- **Write tokens and tool calls.** The D1 table `starts` keeps one row for each write token of `remote` and each MCP tool call of the last hour: its kind, the email of the person and the time. A call adds its row only when the person has fewer rows of that kind than the limit; the same batch deletes the rows older than one hour. A call over a limit gets HTTP 429 with the message and the time to try again: one hour after the oldest row.

## Why

The limits are a decision of each company, so they are settings of the install, not constants of the release. D1 already keeps each build with who pushed it and when, so the build limit needs no new service. The MCP calls are counted in D1 in the same way, before the MCP server handles them. Workers Rate Limiting cannot count them: its period is 10 or 60 seconds, not one hour. The gate is one Durable Object per install because the Worker has no shared memory between its Durable Objects.

## Consequences

`aula-cloud.jsonc` has a new required field `limits`. An install of an older release is deleted and deployed again (ADR 27); to upgrade, add `limits`, run `npx aula-cloud wrangler`, then deploy.

A refused build job has the state `refused` in the D1 table `jobs`, and the pages show it through the check state of a refused build. The example `aula-cloud.jsonc` shows the limits.
