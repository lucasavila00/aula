---
"@beff/aula": minor
"@beff/aula-cli": patch
---

A capability is I/O (ADR 19). The bag of a run holds `assets` (aula's own files), `clock` and `runStorage` (the values of one run, in memory) in place of the engine getters and the `lazies` scope. `engine`, `g2p`, `tagger` and `sampler` are plain functions of the bag that keep their value with `once`. `nodeEngine()` of `@beff/aula/node` is async: `await using run = await videoRun(await nodeEngine())`.
