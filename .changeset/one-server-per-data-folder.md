---
"@beff/aula-cli": patch
---

aula-cloud: the server takes a lock on its folder `data` when it starts. A second server on the same folder does not start, and its error says to stop the other server first.
