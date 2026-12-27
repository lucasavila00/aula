---
"@beff/aula-cli": patch
---

aula-cloud: the git + build server does not start when its builds can use more memory than it has.

**Before:** a server started with any `limits.buildsAtOnce` and `limits.maxMemoryGigabytes`. When the two together were more than its memory, the system stopped a build later, at a moment with much work.

**Now:** the server compares `buildsAtOnce` x `maxMemoryGigabytes` with its memory, or that of its container, at its start. When it is more, the server ends with an error that has the numbers and says what to change.
