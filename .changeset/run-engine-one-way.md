---
"@beff/aula": minor
"@beff/aula-cli": patch
---

`runEngine()` of the open run is the one way to get the engine. The global of the run and `runEngine()` are in `aula-engine`; `@beff/aula` re-exports `runEngine()`. Every entry opens one run: the CLI, each pool worker, the player's worker and each test. No function takes an engine client parameter, and the bag keeps no engine client. The text functions of `aula-engine` that only forwarded a call to the engine are removed: call `runEngine().engine.<name>` or the value-converting wrapper. `runEngine()` outside a run is an error that names `videoRun`.
