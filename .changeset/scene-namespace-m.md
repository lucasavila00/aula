---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

The scene API is one namespace object, `m`, like Vitest's `vi`. Scenes write `import { m, defineScene } from "@beff/lonim"` and `m.Circle(...)`, `m.FadeIn(...)`, `m.UP`; types are `m.Mobject`, `m.Point` and the like. The flat named exports are removed. The runner type `Theme` moves to `@beff/lonim/text`. Diagnostics suggest `m.<Name>` for a misspelled or missing name.
