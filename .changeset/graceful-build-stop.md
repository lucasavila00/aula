---
"@beff/aula-cli": patch
---

aula-cloud: on `SIGTERM`, the server ends its running builds itself, and puts the next build of each one at the top of the queue. Before, the builds broke in the middle, and the next server waited for their locks, 30 seconds at most. Now it starts them at once. A build that makes speech first ends the sentences that it started, in 20 seconds at most, and the server keeps them: `aula narrate` starts no other sentence after `SIGTERM`.
