---
"@beff/aula-cli": patch
---

aula-cloud: a person can stop or restart a build that waits or runs. The buttons **Stop** and **Restart** are on the page of the build and in the queue of the page **Builds**. A stop kills the processes of the build at once, and the build ends as "Stopped" with the person who did it. A restart stops the build and puts a new build of the commit in the queue. It counts for the hourly limit of the person who restarts: over the limit, it changes nothing. The page **Activity** has each stop. The tools `list` and `retry` tell the agent who stopped a build, and not to retry it unless the person asks. A database table changed: start the server with no data.
