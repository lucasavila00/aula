---
"@beff/aula": patch
"@beff/aula-cloud": minor
---

aula-cloud now limits what a person and an agent can start. Each install sets its limits in the required field `limits` of `aula-cloud.jsonc`: `buildsPerPersonPerHour`, `buildsAtOnce`, `tokensPerPersonPerHour` and `toolCallsPerPersonPerHour`, each a whole number of 1 or more. `npx aula-cloud wrangler` refuses a config without `limits`, or with a missing or wrong field, and names the field. To upgrade an install, add `limits` to `aula-cloud.jsonc`, run `npx aula-cloud wrangler`, then `npx wrangler deploy`.

A build over `buildsPerPersonPerHour` is refused: its commit has the state `refused` in `list`, on its draft and commit pages and on its build page, with the message that gives the time to push a new commit. The build starts no Container and is not built later by itself. A build waits for a free slot when `buildsAtOnce` builds run. A write token of `remote` over `tokensPerPersonPerHour` or an MCP tool call over `toolCallsPerPersonPerHour` gets HTTP 429 with the time to try again.

The authoring API does not return an object of an ended run in place of a node of a later run that reuses its id.
