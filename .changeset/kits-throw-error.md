---
"@beff/lonim": minor
---

`m.fail` is removed. Kit code throws an ordinary `Error`. An `Error` that kit code throws is reported at the chapter line, with its message and the kit frames, as `E-KIT`. The example kit's own codes (`E-KIT-UNKNOWN-BLOCK`, `E-KIT-UNKNOWN-ROW`, `E-KIT-BLOCK-STYLE`, `E-KIT-SIDE`, `E-KIT-ROWS`, `E-KIT-RECAP-COLUMNS`, `E-KIT-RECAP-TOO-MANY`, `E-KIT-UNKNOWN-FILL`) are now `E-KIT`.

Migration: replace `m.fail(code, message, choices)` with `throw new Error(message)`. Put the allowed values in the message. A test that matched `{ code }` matches the message.
