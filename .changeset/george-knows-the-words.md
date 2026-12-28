---
"@beff/aula-cli": patch
---

**Before:** George, the English voice of aula, chose the rhythm and the pitch of a sentence only from its sounds.

**Now:** he also uses the meaning of the words, and he learned from 5,653 more recordings with names, asides and tags ("..., you know."). His voice file has a small language model for this (ELECTRA-small of Google, Apache-2.0), so its size is 28.4 MB in place of 11.8 MB. `aula check` uses it too, for the length of a sentence. aula makes his speech again.
