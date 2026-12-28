---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula.json` has all of a video, and `AulaVideo` goes away. The code files of a video are its chapters, its thumbnail and its
theme.

```json
{
  "id": "first-video",
  "title": "First video",
  "music": { "seed": "first-video" },
  "theme": "first-video/theme.ts",
  "thumbnail": "first-video/thumbnail.ts",
  "chapters": ["first-video/double-the-side.ts"]
}
```

- Each path starts at the folder of `aula.json`.
- `title` is a text. The narrator speaks it. A word with another reading goes into the lexicon of the theme.
- `music` is `false` or `{ "seed": "…" }`. `theme` is optional.
- A file that is not there, a chapter that is two times in a video, and a wrong title are errors of `aula.json` with their
  line.
- `resolveVideo` takes one argument, `VideoInputs`. `isAulaVideo`, the type `Lazy` and the error `chapter-static-import` go
  away.
- `videos` of the facts of a project hook have `theme`, `thumbnail` and `chapters` in place of `module`.
- A chapter cannot come from a function of a kit: `aula.json` names a file, and the default export of the file is the chapter.
