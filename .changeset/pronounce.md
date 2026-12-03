---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A `say` can tell the narrator how to read one word. Write `pronounce(written, reading)` inside the template: ``say`The file is 4 ${pronounce("GB", { say: "gigabytes" })}.` ``. The screen, the word times and `aula script` show the written word. The narrator speaks the reading: `{ say: "…" }` is plain text, and `{ phonemes: "…" }` is phonemes from Kokoro's token table. `aula check` gives an error when a phoneme is not in the token table, or when the written part is not one word. Every other `${…}` in a row text is still an error. Use `pronounce` only for a word whose reading changes with the context.
