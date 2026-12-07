---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The `long-paragraph` and `fast-chapter` warnings of `aula check` and `aula preview` count the words that the narrator speaks, not the written words. A number is its words: "In 2024 we had 1,024 users." is 11 spoken words, not 6. The narrator gives this count with its word times (`Timing.spoken`, `Speech.spoken`), and the narration of a chapter keeps it on each cue (`spoken`). An estimate of the narration has no count, so it gives no density warning.
