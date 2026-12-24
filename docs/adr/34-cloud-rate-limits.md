# ADR 34: Limit what a person and an agent start in aula-cloud

## Context

Pushes and retries can start expensive builds. A per-person allowance limits repeated requests. A separate limit protects the install when many people start work at once.

## Decision

Each install sets its limits in the required field `limits` of `aula-cloud.jsonc`. There is no default: the server does not start when a field is missing, zero or not a whole number, and the error names the missing field, or the line and the column of the wrong value.

| Field | Limits |
| --- | --- |
| `buildsPerPersonPerHour` | The builds that one person's pushes and retries start in one hour |
| `buildsAtOnce` | The builds that run at once in the install; a new build waits for a free one |
| `tokensPerPersonPerHour` | The write tokens that `remote` gives one person in one hour |
| `toolCallsPerPersonPerHour` | The MCP tool calls of one person in one hour |

These limits count by person. A request with no sign-in has no person, so it has no such limit: it writes nothing to the database ([ADR 28](28-cloud-own-oauth-for-mcp.md#before-a-person-signs-in)), and it does not read the issuer again ([ADR 46](46-cloud-server.md#what-the-server-keeps-in-memory)). There is no limit by IP address, because the server does not know the proxy in front of it. An install with a [public project](25-cloud-visibility.md#a-public-project) puts that limit [in its proxy or CDN](../cloud/install.md#an-install-with-a-public-project).

## Enforcement

The database counts queued starts by person over a rolling hour. A retry counts against the person who requests it. A build over the hourly limit ends as `refused` before it runs. It needs a new request to run again.

The server gives the slots of `buildsAtOnce` in queue order. A build holds its slot until it ends ([ADR 39](39-cloud-build-states.md)).

The database also records the starts of each kind of [token or tool request](../../crates/aula-cloud-server/src/limits.rs). An over-limit request gets HTTP 429 and the time to try again.
