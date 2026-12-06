---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check` adds a diy `runStorage` capability (`InMemoryRunStorage`) for one run. Its typed maps hold cue G2P so the duration model and the notes share one pass. The store is cleared at the end of the run. The check text stays the same.
