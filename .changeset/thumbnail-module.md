---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The thumbnail of a video is a module of its own: `AulaVideo({ thumbnail: () => import("./thumbnail.ts") })`, and the module exports `AulaThumbnail((theme) => mobject)`. The page draws each thumbnail from that file alone, with no download or run of the code of the videos. The bundle of a site is split at each `import()` into files in `code/`. `aula check` of whole videos finds a thumbnail that is not an `import()` (`thumbnail-not-import`) and a thumbnail module that imports the video or a chapter (`thumbnail-imports-video`).
