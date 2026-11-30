---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The scene API is one namespace object, `m`, like Vitest's `vi`. Scenes write `import { m, defineScene } from "@beff/aula"` and `m.Circle(...)`, `m.FadeIn(...)`, `m.UP`; types are `m.Mobject`, `m.Point` and the like. The flat named exports are removed. The runner type `Theme` moves to `@beff/aula/text`. Diagnostics suggest `m.<Name>` for a misspelled or missing name.
