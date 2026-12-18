# ADR 18: A test opens its aula run with `await using`

## Context

The sync authoring API (`m.*`, [ADR 08](08-sync-moves.md)) reads the engine of the current run from a module global of `@beff/aula`, so each host must set and clear it.

## Decision

1. `@beff/aula` has one way to open a run: `await using run = await videoRun(capabilities)`. The close of the run clears the global. Only `@beff/aula` knows the global.
2. Each host (the CLI, the player, a test) opens a run around the code of a video that it calls, and gives its own engine capability.
3. A test opens its run in the test: `await using run = await videoRun(await nodeEngine())`. `nodeEngine()` of `@beff/aula/node` gives the root bag of a test: the engine loads one time for each worker, kept in its `runStorage` ([ADR 19](19-capabilities-are-io.md)). It also gives MathJax, which loads at the first formula.
4. aula ships no test-runner entry. `@beff/aula` has two entries: `.` and `./node`.
5. An `m.*` call outside a run is an error that names `videoRun`. There is no fallback engine.

## Consequences

- A test shows where its run starts and ends. Any test runner can run kit tests.
- A module may not make Mobjects at its top level: it does that in a function or in a test.
