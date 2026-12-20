---
"@beff/aula-cloud": minor
---

`tokensPerPersonPerHour` and `toolCallsPerPersonPerHour` now count one hour, not one minute. The Worker counts the write tokens of `remote` and the MCP tool calls of each person in the D1 table `starts`, and the time to try again is one hour after the oldest call of the hour. The Wrangler config has no `ratelimits` now: run `npx aula-cloud wrangler`, then `npx wrangler deploy`.

The git routes of aula-cloud read only the `Bearer` header that `remote` gives. Do not put a token in a git URL (`Basic`): use the command of `remote`.
