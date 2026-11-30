---
"@beff/lonim": minor
---

Expected failures of the engine are `Either` values, not throws:

- `@beff/lonim/errors` exports the type `Either<E, A>` (`{ _tag: "Left"; left: E } | { _tag: "Right"; right: A }`). `parseJson` returns `Either<LonimError, unknown>`.
- `check` and `timeline` of `@beff/lonim/text` return `Either<LonimError, …>`: a narration that does not parse is the `Left`.
- `@beff/lonim/run` exports `importUserModule(load)`: an import of a chapter, kit or theme module, with its error as a `Left`.
- The engine API that chapters call still throws. lonim changes that throw into a diagnostic where it runs the chapter.
