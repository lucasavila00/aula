---
"@beff/aula-cli": patch
---

`check`, `timeline` and `preview` keep the clock of each cue (its word times and its length) in `node_modules/.cache/aula/cues/` of the aula install. The next run times only the cues that changed.
