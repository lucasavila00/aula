---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Remove the heavy lock from the CLI.
Commands do not wait for `~/.cache/aula/heavy.lock`.
Add `check` and `script` to the timing command lists in the CLI README and in the documents.
