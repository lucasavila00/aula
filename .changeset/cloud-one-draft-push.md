---
"@beff/aula-cloud": patch
---

The git guard of aula-cloud refuses a push that updates more than one branch. Push one draft at a time: `git push origin <draft>`. A push of many branches at once, for example `git push --all` or `git push --mirror`, no longer starts a build for each branch.
