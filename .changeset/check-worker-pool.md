---
"@beff/aula-cli": patch
"@beff/aula": patch
"@beff/aula-method": patch
---

Use a pool of long-lived check workers for playlist `aula check`, so each worker loads the engine and weights once.
