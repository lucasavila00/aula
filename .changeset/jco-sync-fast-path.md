---
"@beff/aula-cli": patch
---

The renderer's JS glue calls the sync exports of its component with no task per call (jco's `perfSyncFastPath`); the glue is 56 KB smaller.
