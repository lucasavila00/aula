---
"@beff/aula-cli": patch
---

The background process ends the type checker of a project 10 minutes after the end of the last run of the project. Before, it counted from the start of the run, so after a long export the next command had to start a new one.
