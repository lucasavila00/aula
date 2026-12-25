---
"@beff/aula-cli": patch
---

aula-cloud: the description of the tool `list` says what the queue does. A build that has not ended is "in the queue", with no time limit, or "starting" before its first step. A stopped build shows why it stopped, and an agent does not retry it when its error says that the next build starts by itself. Before, the description named a step "not started" and a stop after 60 minutes in the queue, which the server does not have.
