---
"@beff/aula-cloud": minor
---

aula-cloud now refuses a push that has a commit whose committer email is not the email of the signed-in person whose write token made the push. The refusal names the commit and gives the command to fix it: `git config user.email <the person's email>, then amend the commit and push again.` The author is not checked: it can be another person or the agent. The clone command of the MCP tool `remote` now sets `user.name` and `user.email` to that person.
