---
"@beff/aula": minor
"@beff/aula-method": minor
---

Breaking: a reading has `say` and `phonemes` at the same level (#1132). `say` is text that every provider of voices reads; `phonemes` has the phonemes of each provider that reads phonemes, keyed by the provider (only `aula`). A provider says its phonemes, else the `say`, else the word as written. The provider tables of #1071 are gone:

- `pronounce("GB", { aula: { say: "gigabytes" }, phonon: { say: "gigabytes" } })` is now `pronounce("GB", { say: "gigabytes" })`.
- `pronounce("Mobject", { aula: { phonemes: "ˈɛm ˈɒbʤɪkt" }, phonon: { say: "M object" } })` is now `pronounce("Mobject", { say: "M object", phonemes: { aula: "ˈɛm ˈɒbʤɪkt" } })`.
- `lexicon: { aula: { GB: { say: "Great Britain" } }, phonon: { GB: { say: "Great Britain" } } }` is now `lexicon: { GB: { say: "Great Britain" } }`, and a kit's lexicon is spread as `lexicon: { ...lexicon, … }`.

`aula check` gives an error for a reading with no `say` and no phonemes, a key of a reading that is not `say` or `phonemes` (the old tables too), and phonemes for a provider that reads text (`phonon`). The types `Readings` and `TextReading` are gone; `Reading` is the new form, and `ProviderPhonemes` is the type of its `phonemes`. The skill's rule "Said right" shows the new form.
