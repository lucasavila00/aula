# ADR 18: Only the sync API reads the engine from a global

## Context

The authoring API is synchronous, as Manim's is (`m.*`, `s.play`, [ADR 08](08-sync-moves.md)). The authoring code of a video has no capabilities bag, and it cannot `await` the engine. All other code has the bag ([ADR 19](19-capabilities-are-io.md)).

We chose a module global of the open run, as React does: the run of a video sets the global, and the authoring API reads it. We accept one global, private to `@beff/aula`, for a clean authoring API. All other code gets the engine from the bag ([ADR 19](19-capabilities-are-io.md)).

## Decision

1. `@beff/aula` has one way to open a run: `await using run = await videoRun(capabilities)`. `videoRun` gets the engine from the bag and sets the global. The close of the run clears it.
2. The global is in `@beff/aula` and is private to it: the package does not export it, and no other package reads it. Only the authoring API (`m.*`) and the code that runs a chapter read it. `currentRun()` is the open run, `currentEngine()` is its engine, and `engine()` is the functions of that engine.
3. Each entry (the CLI, each worker of the pool, the player, a test) opens a run around the chapter code that it calls, with its own bag. The run keeps that bag.
4. All other code gets the engine from the bag. Async code calls `await getEngineMemoized(capabilities)`. Sync code takes `capabilities` and calls `getEngine(capabilities)`, which reads the loaded engine from `runStorage`. No function takes the engine as a parameter. When the authoring API calls a function of another package, it gives the bag of the open run, not the engine.
5. A test opens its run in the test: `await using run = await videoRun(await nodeEngine())`. `nodeEngine()` of `@beff/aula/node` gives the root bag of a test. It also gives MathJax, which loads at the first formula.
6. aula ships no test-runner entry. `@beff/aula` has two entries: `.` and `./node`.
7. An authoring call outside a run is an error that names `videoRun`. `getEngine(capabilities)` before the load is an error that names `getEngineMemoized`. There is no fallback engine.

## Rejected options

- **An async API (`await s.play`):** each engine call adds latency, and the Rust interface of the engine becomes more complex.
- **An async context (`AsyncLocalStorage`):** the run of a video sets a plain global, as React does. It needs no async context.
- **The global for all code:** a global hides what a function uses. Code that can take the bag takes it. Only the sync authoring API cannot.
- **The engine as a parameter:** a built value is never a parameter ([ADR 19](19-capabilities-are-io.md)).

## Consequences

- A test shows where its run starts and ends. Any test runner can run kit tests.
- A module may not make Mobjects at its top level: it does that in a function or in a test.
