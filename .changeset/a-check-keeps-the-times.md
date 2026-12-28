---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

Each command keeps how the voice says each text, and the predicted time of each sentence, in the folder `aula-check/` of the asset cache.

**Before:** each command read all the texts again, and only the background process remembered the predicted times.

**Now:** the voice reads only the texts that changed, and predicts the times of only the new sentences. The background process remembers no times.
