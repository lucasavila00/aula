---
"@beff/aula-cloud": minor
---

A pipeline runs `aula build` to make the site of a commit. The list of builds, `list` and the errors name that step `aula build`.

It builds only a repository whose `@beff/aula-cli` is this release or later, because an older one has no `aula build`. An older version fails with one line that names the version to use.
