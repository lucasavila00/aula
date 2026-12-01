---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-narration": minor
---

The narration is one WIT record, `narration`, and not JSON text. TypeScript uses its generated type `Narration` (export of `@beff/aula/text`), with camel-case fields. Rust uses one struct, `aula_engine::Narration`.

Migration:

- `renderChapter(project, n, { metaJson })`: give `{ narration }`, the object.
- `estimateNarration` gives a `Narration`, not JSON text. `check` and `timeline` take a `Narration`.
- `chapterMeta` takes and gives a `Narration`.
- In `@beff/aula-narration`, a cue has `startFrame`, `speechStartFrame`, `endFrame` and `words` with `startFrame`. A word has no end frame. `chaptersOf` gives `NarrationChapter` (`firstCue`, `startFrame`, `endFrame`). `CueWord` and `ChapterSpan` are removed.
- A cue always has `speechStartFrame` and `words` (empty in an estimate). A chapter always has its frames. The narration has no `estimated` field.
- In Rust, `aula_engine::Meta`, `Meta::parse`, `aula_project::narration::{Word, Cue, Chapter, Narration}` and `Cue::engine` are removed. Use `aula_engine::narration::{Word, Cue, Chapter, Narration}` and `aula_project::narration::estimate`.
