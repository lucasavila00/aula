---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Chapters are lazy parts, as the thumbnail is: write `chapters: [() => import("./first-chapter.ts")]`. The entry of a site then holds only the titles, the themes and the thunks. The page imports it and calls `video.thumbnail()` to draw a card, and loads the chapter files of a video only when it plays that video. `aula check` of whole videos, `aula site` and `aula web` fail with `chapter-static-import` when an `import` statement brings a chapter module into the entry or into a thumbnail module.

The page lists the videos from the site bundle that `aula site` and `aula web` write, and loads no chapter to list them. `aula site` and `aula web` draw no thumbnail: `aula check` draws each one and finds a thumbnail that throws.
