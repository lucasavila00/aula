# ADR 18: The sync API reads the engine from the open run

## Context

The authoring API is synchronous (`m.*`, `s.play`, [ADR 08](08-sync-moves.md)). Synchronous code cannot `await` the engine, so it must get the loaded engine in a different way.

We chose a module global of the open run, as React does: the run of a video sets the global, and the clean API reads it. We accept less clean engine code (a global, and the engine as a parameter of sync functions) for a clean authoring API.

## Decision

1. `@beff/aula` has one way to open a run: `await using run = await videoRun(capabilities)`. The close of the run clears the global. Only `@beff/aula` knows the global.
2. Each host (the CLI, the player, a test) opens a run around the code of a video that it calls, and gives its own engine capability.
3. A test opens its run in the test: `await using run = await videoRun(await nodeEngine())`. `nodeEngine()` of `@beff/aula/node` gives the root bag of a test: the engine loads one time for each worker, kept in its `runStorage` ([ADR 19](19-capabilities-are-io.md)). It also gives MathJax, which loads at the first formula.
4. aula ships no test-runner entry. `@beff/aula` has two entries: `.` and `./node`.
5. An `m.*` call outside a run is an error that names `videoRun`. There is no fallback engine.
6. Sync code of `@beff/aula` reads the engine with `runEngine()`, or takes the loaded engine (`EngineClient`) as a parameter. This is the one exception to the rule that a built value is never a parameter ([ADR 19](19-capabilities-are-io.md)).

## Rejected options

- **An async API (`await s.play`):** each engine call adds latency, and the Rust interface of the engine becomes more complex.
- **An async context (`AsyncLocalStorage`):** the run is synchronous, so a plain global is sufficient.

## Consequences

- A test shows where its run starts and ends. Any test runner can run kit tests.
- A module may not make Mobjects at its top level: it does that in a function or in a test.
