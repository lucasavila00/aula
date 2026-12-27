---
"@beff/aula-cli": patch
---

aula-cloud: on `SIGTERM`, the server ends its running builds itself, and puts the next build of each one at the top of the queue. Before, the builds broke in the middle, and the next server waited for their locks, 30 seconds at most. Now it starts them at once.
