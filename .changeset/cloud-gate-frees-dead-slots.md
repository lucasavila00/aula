---
"@beff/aula-cloud": patch
---

A build whose run stops before it ends (a deploy, a crash, `wrangler dev` stopped) no longer keeps its slot of `buildsAtOnce` forever. Within about one minute, the job gets the state `stopped` with a message to retry it, its Container stops, and the next build gets the slot. Before, the job stayed `running` and every later build waited.
