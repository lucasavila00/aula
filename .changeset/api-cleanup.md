---
"@beff/lonim": minor
"@beff/lonim-cli": minor
"@beff/lonim-narration": minor
---

One name and one way for each part of the API. TypeScript checks the types, so lonim no longer checks them at run time. There are no aliases for the old names.

Run a chapter:

- `readChapter(chapter, { theme, chapter, chapters, file })` → `readChapter(project, number, { theme, host? })`. It gives `{ ok, diagnostics, value }`, and `value` is the chapter's text.
- `renderChapter(chapter, { theme, metaJson, fps, lint, cues, name, … })` and `renderTitle(options)` → `renderChapter(project, number, { theme, metaJson, fps?, lint?, host? })`. Number 0 is the title card.
- `readProjectChapter` and `renderProjectChapter` of `@beff/lonim/run` → `readChapter` and `renderChapter` of `@beff/lonim`. `ChapterResult`, `ReadOptions`, `RenderOptions` and `Host` are exported from `@beff/lonim`.
- `ChapterRead` and `TitleOptions` are removed. `ChapterRun` has no `text` and no `windowStart`.
- `isChapterDefinition` is removed. `isProjectDefinition` stays: the CLI checks the entry module with it.

Errors:

- `EngineError` (of `@beff/lonim/errors`) and `KitError` → `LonimError`, with `code`, `message`, `hint` and `diagnostic`.
- `defineChapter` and `defineProject` do not check their fields (`E-CHAPTER-DEFINE` and `E-PROJECT-DEFINE` are removed).
- `m` does not check the types of its arguments. It still checks finite numbers, colours, an animation that plays two times and LaTeX.
- `E-JS-IMPORT`, `E-JS-REFERENCE` and `E-JS-TYPE` have no "did you mean" hint. The hint says to run `tsc`.

Removed from `m` and `Mobject`, because nothing used them: `m.TippedLine`, `m.SmoothCurve`, `m.CurveThrough`, `takePath`, `kind`, `isText`, `isArrow`, `className`, `getDrawnFillOpacity` and `named`. For a dot made from a circle, use `m.Dot(point, { radius, color })`.

Names:

- `lonim render --frames` → `lonim render --stills`. The `frames/` folder → `stills/`, also in `chapter` and `review-pack` output.
- The storyboard view, the WIT and the Rust engine call a move with no function an open move (`todo` → `open`).
- Docs and messages say "project" for what `defineProject` makes, and "video" only for the MP4.

Engine:

- `narrationScript` of `@beff/lonim/text` gives a list of `ScriptCue` records (`text`, `kind`, `place`), not JSON text. `@beff/lonim-narration` uses this `ScriptCue` type, and `narrate` takes the cues, not JSON text.
- The WIT function `near` and the Rust `lonim_diagnostic::near` are removed.
- The engine has no cue window: the `cues` argument of the WIT `render` and `window-start` are removed. `lonim chapter --line` still renders one paragraph.
- Lint messages quote text with Rust's `{:?}` (`"cash"`, not `'cash'`), and `W-LINT-LATE` gives one decimal.

CLI and development:

- The CLI no longer builds the engine again when a crate changes, and `@beff/lonim/build` is removed. In a checkout, run `pnpm build:engine` after a change to a crate.
- The codemods are removed from the repository.
