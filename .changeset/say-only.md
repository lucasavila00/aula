---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A reading of a word is only `{ say: "…" }`, in the video lexicon and in `pronounce`: write the word as it sounds, in words, and each voice says this text. `phonemes`, the type `FamilyPhonemes` and the command `aula tokens` are gone.

```ts
lexicon: { nginx: { say: "engine x" } }
say`The file is 4 ${pronounce("GB", { say: "gigabytes" })}.`
```

The notes `unknown` and `unsure` of `aula check` name the word and show no phonemes, and in the JSON they have no `reading`. The note `reader` and the errors `lexicon-symbols`, `lexicon-no-phonemes` and `pronounce-symbols` are gone. A reading with no spoken words is `lexicon-empty-reading` or `pronounce-empty`.
