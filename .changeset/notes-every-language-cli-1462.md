---
"@beff/aula-cli": patch
---

`aula check` gives notes in every language (#1462): the provider notes now run for pt-BR and es-419 as they do for English (Phonon has pt-BR voices), and a language with no ambiguous list and no dictionary to miss gets one `missing-data` note naming that, instead of no notes at all. A note is not a finding: counts and exit code are unchanged, and English output is unchanged.
