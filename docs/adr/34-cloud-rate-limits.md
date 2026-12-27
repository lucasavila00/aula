# ADR 34: Limit what a person and an agent start in aula-cloud

## Context

Pushes and retries can start expensive builds. A per-person allowance limits repeated requests. A separate limit protects the install when many people start work at once.

## Decision

Each install sets its limits in the required field `limits` of the settings file of the [two servers](46-cloud-server.md). There is no default: a server does not start when a field is missing, zero or not a whole number, and the error names the missing field, or the line and the column of the wrong value.

| Field | The file of | Limits |
| --- | --- | --- |
| `buildsPerPersonPerHour` | The git + build server | The builds that one person's pushes and retries start in one hour |
| `buildsAtOnce` | The git + build server | The builds that run at once in the install; the others wait in the queue |
| `gitTokensPerPersonPerHour` | The frontend server | The write tokens that `remote` gives one person in one hour |
| `mcpToolCallsPerPersonPerHour` | The frontend server | The MCP tool calls of one person in one hour |

The git + build server writes its two limits in the row of the table [`s2s`](../contracts/stored-data.md#s2s) when it starts. The frontend server reads them there.

These limits count by person. A request with no sign-in has no person, so it has no such limit: it writes nothing to the database ([ADR 28](28-cloud-own-oauth-for-mcp.md#before-a-person-signs-in)), and it does not read the issuer again ([ADR 46](46-cloud-server.md#what-the-frontend-server-keeps-in-memory)). There is no limit by IP address, because the server does not know the proxy in front of it. An install with a [public project](25-cloud-visibility.md#a-public-project) puts that limit [in its proxy or CDN](../cloud/install.md#an-install-with-a-public-project).

## Enforcement

The database counts the builds that each person puts in the queue over a rolling hour. A retry or a restart counts against the person who requests it. A build that the queue makes again [after a lost build](39-cloud-build-states.md#a-lost-build) does not count. The transaction that writes the row of a build counts first: over the limit, the build never waits, and its row is `refused` from the start. It needs a new request to run again.

The queue starts a build only while fewer than `buildsAtOnce` rows are `running` ([ADR 39](39-cloud-build-states.md#the-queue)).

The database also records the starts of each kind of [token or tool request](../../crates/aula-cloud-bff/src/limits.rs). Over a limit, the answer of the tool is an error with the time to try again.
