---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check`, `aula web` and `aula site` find the projects in the root folder. A project folder gives one project. A playlist folder gives the projects in its subfolders. These commands do not check a project with `draft: true` unless you pass `--include-drafts`. For each draft that they skip, they print `skipping <folder> because it is a draft (pass --include-drafts to check it)`. You can run `aula check` on a playlist folder. You do not need a shell loop. If every project is a draft, `aula check` exits with code 0.
