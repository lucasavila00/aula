---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check` adds a diy `runStorage` capability (`InMemoryRunStorage`) with typed maps of pure cue-text → G2P values. The duration model and the notes share one pass. The store stays in memory for the process (no clear, no disk). The check text stays the same.
