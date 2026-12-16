---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The thumbnail of a video is a module of its own: `AulaVideo({ thumbnail: () => import("./thumbnail.ts") })`, and the module exports `AulaThumbnail((theme) => mobject)`. The bundle of a site is split at each `import()` into files in `code/`.
