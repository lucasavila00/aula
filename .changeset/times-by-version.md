---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The predicted times of the sentences are in the folder `aula-times/<version>/` of the asset cache, not in `aula-times/`. Each version of aula reads only its own times, so two projects on one computer can have two versions of aula.
