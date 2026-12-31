---
"@beff/aula-cli": patch
---

A build of aula-cloud belongs to a commit, and no longer to a draft.

**Before:** aula-cloud refused a push when its newest commit was already in another draft.

**Now:** two drafts can have the same commit, and they use its one build. The address of the page of a commit has the branch: `commits/<branch>/<commit>`.
