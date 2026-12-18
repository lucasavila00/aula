---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The engine reads and writes its kept cue times and the update cache through a small synchronous `files` import. The files in `cues/` and `update.json` keep the same format, the update notice keeps the same text, and the checks of a kept cue and of the update cache run in the engine. The cue build hash is now computed by the engine.
