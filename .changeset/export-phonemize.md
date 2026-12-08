---
"@beff/aula": minor
"@beff/aula-method": patch
---

`@beff/aula` exports `phonemize` (#894). `await phonemize(text, lexicon)` gives the phonemes that the narrator reads for a text, with an optional project lexicon. It loads the engine and the G2P data on its first call, so it needs no setup, in Node and in a Vitest test. Use it to test a reading before the narration: `await phonemize("aula", { aula: { say: "ow la" } })`. `@beff/aula/text` stays private. In `@beff/aula-method`, rule 12 of RULES.md names this import in place of `@beff/aula/text`, which the published package does not export.
