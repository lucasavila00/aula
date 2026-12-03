---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`defineProject` has a new field, `lexicon`. It is a plain object: each key is a written word, and each value is a reading, the same object that `pronounce` takes (`{ say: "…" }` or `{ phonemes: "…" }`). The narrator speaks the reading at each use of the word in a `say`, in every chapter. The screen, the word times and `aula script` show the written word. The match is the whole word, with marks around it and a possessive (`(aula)`, `aula's`). The case must be the same, but a key that starts with a lowercase letter also matches the word with a capital first letter. For each word, the first that has it gives the reading: `pronounce`, then the project lexicon, then aula's own lexicon, then misaki and eSpeak NG. A kit can export a `lexicon` object, and a project spreads it into its own. `phonemize` of `@beff/aula/text` takes an optional lexicon. `aula check` gives an error at the `defineProject` call when a key is not one word, when a `say` reading is empty, or when a phoneme is not in Kokoro's token table.
