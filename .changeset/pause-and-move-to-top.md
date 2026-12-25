---
"@beff/aula-cli": patch
---

aula-cloud: a person can move a build that waits to the top of the queue, and pause and continue the queue. In code mode, the page **Builds** has **Pause** and **Continue** above the queue, and one menu for each build with **Move to top**, **Restart** and **Stop**. The page of a build that waits has **Move to top** too. In a paused queue, no new build starts, and those that run continue. The pause has no time limit and stays through a start of the server. The pages and the tool `retry` say who paused the queue. The database tables changed: start the server with no data.
