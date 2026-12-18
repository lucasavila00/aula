# ADR 18: The sync API reads the engine from the open run

## Context

The authoring API is synchronous, as Manim's is (`m.*`, `s.play`, [ADR 08](08-sync-moves.md)). Synchronous code cannot `await` the engine, so it must get the loaded engine in a different way.

We chose a module global of the open run, as React does: the run of a video sets the global, and the clean API reads it. We accept a global in the engine code for a clean authoring API.

## Decision

1. `@beff/aula` has one way to open a run: `await using run = await videoRun(capabilities)`. `videoRun` loads the engine and sets the global. The close of the run clears it.
2. The global and `runEngine()` are in `aula-engine`, the lowest package, so every package can read the engine.
3. Each entry (the CLI, each worker of the pool, the player, a test) opens a run one time, around the code of a video that it calls, and gives its own engine capability.
4. All code, sync or async, gets the engine with `runEngine()`. This is the one way. No function takes the engine as a parameter, and no code gets it from the bag. Only `videoRun` uses the loader.
5. A test opens its run in the test: `await using run = await videoRun(await nodeEngine())`. `nodeEngine()` of `@beff/aula/node` gives the root bag of a test. It also gives MathJax, which loads at the first formula.
6. aula ships no test-runner entry. `@beff/aula` has two entries: `.` and `./node`.
7. An engine call outside a run is an error that names `videoRun`. There is no fallback engine.

## Rejected options

- **An async API (`await s.play`):** each engine call adds latency, and the Rust interface of the engine becomes more complex.
- **An async context (`AsyncLocalStorage`):** the run of a video sets a plain global, as React does. It needs no async context.
- **The engine as a parameter, or kept in the bag:** that is a second way to get the engine.

## Consequences

- A test shows where its run starts and ends. Any test runner can run kit tests.
- A module may not make Mobjects at its top level: it does that in a function or in a test.
