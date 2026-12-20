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

- **Builds.** The Workflow `Build` takes the email of the pusher from the committer of the pushed commit. A manual retry keeps the email of the person who retries it. The D1 row of each build pipeline keeps that email (`pushed_by`) and the time its run took it (`queued_at`, [ADR 39](39-cloud-pipeline-states.md)): a push or retry over `buildsPerPersonPerHour` is refused before it starts a Container. A pipeline that ended before its run took it does not count. Its row and its R2 pipeline have the state `refused` and the message with the time to push a new commit. A refused build is not built later by itself; a new push or retry starts a new build. The message goes through the same pages and `list` line as a failed build.
- **Builds at once.** The Durable Object `BuildGate` holds the active build keys of the install, in its storage. A build asks it for a slot and waits in FIFO order when `buildsAtOnce` builds run; it releases the slot when the build ends. A pipeline waits `queued` for its slot. The Pipeline of each pipeline that is not ended keeps a hold with a deadline in its storage, and its alarm ends the pipeline at the deadline or when its run stopped with its instance (a deploy, a crash): the pipeline is `stopped`, its Container stops, then its slot or its place in the queue is released ([ADR 39](39-cloud-pipeline-states.md)). A pipeline starts its Container only with a slot, and the alarm stops a Container before it releases its slot, so no more than `buildsAtOnce` builds run. There is no separate queue of refused builds and no retry of one.
- **Write tokens and tool calls.** The D1 table `starts` keeps one row for each write token of `remote` and each MCP tool call of the last hour: its kind, the email of the person and the time. A call adds its row only when the person has fewer rows of that kind than the limit; the same batch deletes the rows older than one hour. A call over a limit gets HTTP 429 with the message and the time to try again: one hour after the oldest row.

## Why

The limits are a decision of each company, so they are settings of the install, not constants of the release. D1 already keeps each build with who pushed it and when, so the build limit needs no new service. The MCP calls are counted in D1 in the same way, before the MCP server handles them. Workers Rate Limiting cannot count them: its period is 10 or 60 seconds, not one hour. The gate is one Durable Object per install because the Worker has no shared memory between its Durable Objects.

## Consequences

`aula-cloud.jsonc` has a new required field `limits`. An install of an older release is deleted and deployed again (ADR 27); to upgrade, add `limits`, run `npx aula-cloud wrangler`, then deploy.

A refused build pipeline has the state `refused` in the D1 table `pipelines`, and the pages show it through the check state of a refused build. The example `aula-cloud.jsonc` shows the limits.
