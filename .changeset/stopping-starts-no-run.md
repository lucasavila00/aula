---
"@beff/aula-cli": patch
---

aula-cloud: a server that stops starts no run of the queue. Before, it could start the next run at the moment of its stop, and the list of the runs then had one more stopped run.
