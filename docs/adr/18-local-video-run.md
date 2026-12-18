# ADR 18: Only the sync API reads the engine from a global

## Context

The authoring API is synchronous, as Manim's is (`m.*`, `s.play`, [ADR 08](08-sync-moves.md)). The authoring code of a video has no capabilities bag, and it cannot `await` the engine. All other code has the bag ([ADR 19](19-capabilities-are-io.md)).

We chose a module global of the open run for the authoring API only, as React does: the run of a video sets the global, and the clean API reads it. We accept one global for a clean authoring API. All other code gets the engine by dependency injection, from the bag.

## Decision

1. `@beff/aula` has one way to open a run: `await using run = await videoRun(capabilities)`. `videoRun` gets the engine from the bag and sets the global. The close of the run clears it.
2. The global is private to `@beff/aula`. Only the authoring API (`m.*`) and the chapter code that it runs read it. No other package imports it.
3. Every other package gets the engine from the bag: `await getEngineMemoized(capabilities)` in async code. Sync code takes `capabilities` and reads the engine that its entry already loaded into the bag.
4. Code that runs the code of a video (the CLI, a worker of the pool, the player, a test) opens a run around it.
5. No function takes the engine as a parameter ([ADR 19](19-capabilities-are-io.md)).
6. A test opens its run in the test: `await using run = await videoRun(await nodeEngine())`. `nodeEngine()` of `@beff/aula/node` gives the root bag of a test. It also gives MathJax, which loads at the first formula.
7. aula ships no test-runner entry. `@beff/aula` has two entries: `.` and `./node`.
8. An `m.*` call outside a run is an error that names `videoRun`. There is no fallback engine.

## Rejected options

- **An async API (`await s.play`):** each engine call adds latency, and the Rust interface of the engine becomes more complex.
- **An async context (`AsyncLocalStorage`):** the run of a video sets a plain global, as React does. It needs no async context.
- **The global for all code:** code that has the bag has no reason to read a global. A global outside the authoring API hides which code needs the engine.
- **The engine as a parameter:** a built value is never a parameter ([ADR 19](19-capabilities-are-io.md)).

## Consequences

- A test shows where its run starts and ends. Any test runner can run kit tests.
- A module may not make Mobjects at its top level: it does that in a function or in a test.
