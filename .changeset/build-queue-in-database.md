---
"@beff/aula-cli": patch
---

aula-cloud: the rows of the table `builds` are the queue, and one task of the server starts the builds from them. Before, the order was in the memory of the server, and a stop of the server ended each build that waited or ran. Now a build that waits keeps its place. A build that runs holds a lock of 30 seconds in its row: when the server is lost, the lock expires, the build ends as "Stopped", and one new build of the commit starts by itself. No process of a build stays after its end. The state `accepted` is gone: a new build is `queued` or `refused`. A build waits with no time limit.
