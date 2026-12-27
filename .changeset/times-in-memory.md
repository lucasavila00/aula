---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The predicted times of the sentences are in the memory of the background process, and not in files.

**Before:** `aula check`, `aula timeline` and `aula preview` wrote one small file for each sentence in the folder `aula-times/` of the asset cache. Each command read them again, and the folder had its own limit in the settings.

**Now:** the background process keeps the times in one table in its memory. A new process predicts them again. The folder and its setting `cache.times` are gone.
