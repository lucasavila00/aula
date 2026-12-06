---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check`, `aula web` and `aula site` resolve the root to a project list (a project folder is a singleton; a playlist folder is its subprojects), then skip `draft: true` unless `--include-drafts`. Each skip prints `skipping <folder> because it is a draft (pass --include-drafts to check it)`. `aula check` on a playlist folder replaces a manual loop; only-drafts exits 0.
