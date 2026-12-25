---
"@beff/aula-cli": patch
---

aula-cloud: a build waits, for 5 seconds at most, when the system says that the `aula` program is still open for writing, and then starts it. Before, the first build of a version could fail with "Text file busy" when another build ran at the same time.
