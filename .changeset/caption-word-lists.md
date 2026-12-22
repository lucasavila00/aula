---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The captions break their lines with a list of small words for each language, in English, Portuguese and Spanish. A Portuguese or Spanish video no longer downloads a tagger of 6.4 MB, and `aula build --copy-cdn` no longer copies one. Some lines break at another word than before.

The type `NarrationCatalog` has no `taggers`, and the type `LanguageFiles` is removed.
