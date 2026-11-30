---
"@beff/lonim": minor
---

`m.fail` is removed. Kit code throws an ordinary `Error`. It is reported at the chapter line as `E-JS-ERROR`, with its message and the kit frames. The example kit's own codes (`E-KIT-UNKNOWN-BLOCK`, `E-KIT-UNKNOWN-ROW`, `E-KIT-BLOCK-STYLE`, `E-KIT-SIDE`, `E-KIT-ROWS`, `E-KIT-RECAP-COLUMNS`, `E-KIT-RECAP-TOO-MANY`, `E-KIT-UNKNOWN-FILL`) and `E-KIT-FAIL` are removed.

Migration: replace `m.fail(code, message, choices)` with `throw new Error(message)`. Put the allowed values in the message. A test that matched `{ code }` matches the message.
