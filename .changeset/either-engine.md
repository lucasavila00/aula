---
"@beff/aula": minor
"@beff/aula-cli": patch
---

Less error handling: a failure that goes up to the top is thrown where it happens, or is the library's own error, and nothing between touches it. A failure that a caller handles is an `Either`.

- `@beff/aula/errors` exports the type `Either<E, A>` (`{ _tag: "Left"; left: E } | { _tag: "Right"; right: A }`). `parseJson` is removed: JSON that does not parse gives `JSON.parse`'s own error.
- `@beff/aula/run` exports `importUserModule(load)`: the import of a chapter, kit or theme module, with its error as a `Left`.
- `check` and `timeline` of `@beff/aula/text` throw the engine's error (a jco `ComponentError` whose `payload` is the diagnostic). The `aula` command prints it as a diagnostic.
- `aula`: an error of a workspace module (the entry, a chapter, the kit or the theme) shows at its line. A theme module that cannot be found gives Node's "Cannot find module" error.
