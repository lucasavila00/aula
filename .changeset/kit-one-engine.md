---
"@beff/aula": patch
---

`@beff/aula/vitest` makes the engine one time for each Vitest worker. With `isolate: false`, a second test file no longer fails with `Not a valid "Mobject" resource` on a Mobject made at a kit's import.
