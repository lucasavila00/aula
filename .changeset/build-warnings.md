---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The metadata file of `aula build --json-metadata` has the warnings of `aula check`, each with its video, its chapter, its fix and the name of its rule. aula-cloud gives them to the agent in `list`, and shows them on the page of the build. In a repository with `"warningsAreErrors": true`, the file now has each warning as an error.
