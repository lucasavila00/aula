---
"@beff/aula-cli": patch
---

aula-cloud refuses a push whose newest commit is already the newest one of another draft, also when that commit has no build. Before, the push passed, and one commit was in two drafts.
