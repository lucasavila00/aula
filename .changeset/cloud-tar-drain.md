---
"@beff/aula-cloud": patch
---

A build no longer stays "building" for ever when the tar of its site ends in a separate piece: the Worker reads the output of tar to its end, so the Container ends the process and the build is written.
