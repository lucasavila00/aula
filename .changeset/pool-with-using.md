---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The worker pool and the run of a chapter close with `await using` and `using`. When an error stops a command, the command also stops its workers (#941).
