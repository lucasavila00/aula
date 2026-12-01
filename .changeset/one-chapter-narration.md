---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-narration": minor
---

A narration is the narration of one chapter, and the engine makes it. Its cues start at sample 0, and it has no `chapters` list. A video is a list of chapter narrations. One engine function, `chapterNarration`, puts the cues of a chapter on its timeline (the lead-in, the speech and the pause of each cue). The narration of the CLI, of the web app and the estimate all use it. The title card shows the project title, and the chapter cards show the headings, not the spoken text. The checks for a narration that is older than the text are removed: a narration with fewer cues than the text is a prefix.

Migration:

- `Narration` has `sampleRate`, `endFrame` (the length of the audio in samples) and `cues`. `durationSeconds`, `chapters` and the type `NarrationChapter` are removed.
- `narrationScript(title, texts)` gives one list of `ScriptCue` for each chapter (`ScriptCue[][]`, the title card first). A `ScriptCue` has its `speed`.
- `estimateNarration(cues)` takes the script cues of one chapter: `estimateNarration(narrationScript(title, texts)[n])`.
- `check(text, narration)` and `timeline(narration, text)` take one chapter and its narration.
- New: `chapterNarration(cues, spoken, sampleRate)` of `@beff/aula/text`.
- `renderChapter(project, n, { narration })` takes the narration of chapter `n`. The `partial` option is removed: a narration with fewer cues is a prefix. `chapterMeta` is removed.
- In `@beff/aula-narration`, `joinChapter(cues, speeches)` gives `{ samples, narration }`, and `narrateChapter(speak, cues)` speaks the cues of one chapter. `joinCues`, `narrateCues`, `chaptersOf`, `chapterRanges`, `speedOf`, `NarrationScript` and `NarratedCues` are removed.
- In Rust, `aula_engine::narration::Chapter`, `Narration::chapter_cues`, `Narration::chapter_seconds` and `Options::partial` are removed. `Chapter::new` takes the chapter count and returns a `Chapter`. `Chapter::title_card` takes the title. `aula_project::narration::script` gives one list for each chapter, and `aula_project::narration::narration` makes the narration of a chapter.
