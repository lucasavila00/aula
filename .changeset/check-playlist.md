---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check [<folder>]` resolves its root like `aula web` / `aula site`: cwd by default, or the folder argument. A project folder is checked even when `draft: true`. A playlist folder checks every non-draft subproject, prints each result, and exits nonzero if any fail. CI and the method skill use `aula check <playlist-folder>` instead of a manual loop.
