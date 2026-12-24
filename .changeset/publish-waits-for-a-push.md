---
"@beff/aula-cli": patch
---

aula-cloud: a publish at the same moment as a push to its draft waits for the push, up to 10 seconds. On a busy server it could fail with a git error about a lock.
