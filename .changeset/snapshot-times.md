---
"@beff/aula-cli": patch
---

`seconds` of a chapter and of an item is always a number in the snapshot of `aula check --snapshot`, and so is `seconds` of a chapter and of a paragraph in the JSON of `aula diff`. Before, the types also permitted `null`, which no command wrote.
