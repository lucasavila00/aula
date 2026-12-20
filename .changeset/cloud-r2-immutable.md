---
"@beff/aula-cloud": minor
---

The R2 of aula-cloud is immutable (ADR 33). Each write to R2 has the condition `If-None-Match: *`: a key that R2 has is not written again, and nothing deletes an R2 object. The site of a build has an id from its repository and its commit, so a second build of a commit keeps the site of the first. The step of a build that runs is in D1 (`builds.step`), not in R2: R2 has no `running/` objects.
