---
"@beff/aula": minor
---

Expected failures of the engine are `Either` values, not throws:

- `@beff/aula/errors` exports the type `Either<E, A>` (`{ _tag: "Left"; left: E } | { _tag: "Right"; right: A }`). `parseJson` returns `Either<AulaError, unknown>`.
- `check` and `timeline` of `@beff/aula/text` return `Either<AulaError, …>`: a narration that does not parse is the `Left`.
- `@beff/aula/run` exports `importUserModule(load)`: an import of a chapter, kit or theme module, with its error as a `Left`.
- The engine API that chapters call still throws. aula changes that throw into a diagnostic where it runs the chapter.
