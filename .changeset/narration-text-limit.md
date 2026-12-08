---
"@beff/aula": patch
"@beff/aula-cli": patch
---

A narration text that is too long for the narrator is now an error at its place, not a crash of the engine (#944). The limit is 4 096 tokens (words and marks) in one paragraph, heading or title. `aula check`, `aula export`, `aula timeline` and the web player give the error `limit-narration-text` at the line of the paragraph, with its longest `say`, a quote of its start, its length, the limit and the fix: split the paragraph into shorter ones. Many short texts in one call (more than 512 words of one paragraph, read one at a time) no longer crash the engine.
