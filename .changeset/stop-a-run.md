---
"@beff/aula-cli": patch
---

aula-cloud: a person can stop a build that waits or runs. The button **Stop** is on the page of the build and in the queue of the page **Builds**. A stop kills the processes of the build at once, and the build ends as "Stopped" with the person who did it. **Retry** then starts it again. The page **Activity** has each stop. The tool `list` tells the agent who stopped a build, and not to retry it unless the person asks. A database table changed: start the server with no data.
