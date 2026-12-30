---
"@beff/aula": patch
---

`@beff/aula` no longer exports the types `RunProject`, `RunVideo`, `SoundList` and `SoundFile`. They are data that the `aula` program gives to its own JavaScript and to its own pages, and no function of `@beff/aula` takes or returns them.
