---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`config` and `configs` are in aula's pronunciation lexicon, and the G2P reads the past tense of a dictionary word with a doubled consonant (`capped`, `planned`, `dropped`) or with `-ied` (`carried`, `applied`) from its stem. `aula check` no longer gives a "no dictionary has it" note for these words (issue #575).
