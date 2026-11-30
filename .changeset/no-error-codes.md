---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

Diagnostics have no codes. An error or a warning is a message that says what is wrong and how to fix it, with its severity, its `file:line:col`, the source line, the kit frames, the related places and a hint. One condition gives one message in every command: for example, a narration of an older text is "the narration is older than the text", with the hint "run `lonim narrate <project>`".

Breaking changes:

- The text form starts with `error: <message>` or `warning: <message>`, not `error[<code>]: <message>`.
- `--json` diagnostics have no `code` field.
- `Diagnostic.code` is removed from the WIT record, from `@beff/lonim` and from the Rust crate (`Diagnostic::error(message)`, `Diagnostic::warning(message)`). `EngineError.code` and `KitError.code` are removed. The Rust helper `plain(code)` is removed.
- `s.warn(code, message, at?)` is now `s.warn(message, at?)`. A kit `Finding` has no `code`.
- `docs/errors.md` is removed. The fix of each problem is in its message or its hint. The diagnostic format is in `docs/cli.md`.
- Known command failures name the fix: a wrong argument or option points to `lonim help`, a locked project says to wait for the other process, and a missing theme module says to correct `theme` in `package.json`.

Migration:

| Before | After |
| --- | --- |
| `s.warn("W-KIT-NO-LABEL", "no label")` | `s.warn("no label: give the arrow a label")` |
| `{ code: "W-KIT-NO-LABEL", message }` in a paragraph check | `{ message }` |
| A program that reads `code` from `--json` | Read `severity` and `message`. |
| `e.code` of an `EngineError` | `e.message` and `e.hint` |
