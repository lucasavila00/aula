---
"@beff/aula": patch
---

`@beff/aula` no longer exports the types `RunProject` and `RunVideo`. The `aula` program gives these data to its own JavaScript, and no function of `@beff/aula` takes or returns them.
