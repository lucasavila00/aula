# ADR 34: Limit what a person and an agent start in aula-cloud

## Context

Pushes and retries can start expensive builds. A per-person allowance limits repeated requests. A separate limit protects the install when many people start work at once.

## Decision

Each install sets its limits in the required field `limits` of `aula-cloud.jsonc`. There is no default: `npx aula-cloud wrangler` refuses a config without `limits`, or with a field missing, zero or not a whole number, and names the field.

| Field | Limits |
| --- | --- |
| `buildsPerPersonPerHour` | The builds that one person's pushes and retries start in one hour |
| `buildsAtOnce` | The builds that run at once in the install; a new build waits for a free one |
| `tokensPerPersonPerHour` | The write tokens that `remote` gives one person in one hour |
| `toolCallsPerPersonPerHour` | The MCP tool calls of one person in one hour |

## Enforcement

D1 counts queued starts by person over a rolling hour. A retry counts against the person who requests it. A pipeline over the hourly limit ends as `refused` before it starts a Container. It needs a new request to run again.

One `BuildGate` Durable Object coordinates the install because separate Workers cannot count active builds in shared memory. It grants slots in queue order. The [pipeline owner](39-cloud-pipeline-states.md) holds a slot through both steps and releases it on completion or interruption.

D1 also records starts for each kind of [token or tool request](../../packages/aula-cloud-worker/src/rate.ts). An over-limit request gets HTTP 429 and the time to try again.
