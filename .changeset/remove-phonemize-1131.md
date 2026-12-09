---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Breaking: `@beff/aula` no longer exports `phonemize`. Test a reading with the CLI: `aula tokens <folder>` reads JSON lines `{"text"}` on stdin and prints the phonemes that the narrator reads, with the lexicon of the video of the folder (#1131). The skill and the docs name only this way.
