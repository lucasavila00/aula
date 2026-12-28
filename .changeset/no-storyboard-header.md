---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

A video has no storyboard header. `aula timeline` starts with the title and then the chapters, and the JSON of `aula check --json` and `aula timeline --json` has no field `storyboard`.

In the method, the step "Plan" writes the chapter files with their `metaphor`, and the list of the objects as comments of `asset-examples.ts`.
