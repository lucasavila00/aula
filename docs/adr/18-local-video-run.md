# ADR 18: A test opens its aula run with `await using`

Supersedes [ADR 11](11-vitest-setup-entry.md).

## Context

The sync authoring API (`m.*`, [ADR 08](08-sync-moves.md)) reads the engine of the current run from a module global of `@beff/aula`. ADR 11 set this global for kit tests in the Vitest setup module `@beff/aula/vitest`. The setup was hidden in the config, the global stayed set for the whole worker, and aula tied itself to one test runner. Inside the repository, other packages set the same global through the private entry `@beff/aula/run-engine` ([#1726](https://github.com/lucasavila00/aula/issues/1726)).

## Decision

1. `@beff/aula` has one way to open a run: `await using run = await videoRun(capabilities)`. The close of the run clears the global. Only `@beff/aula` knows the global.
2. Each host (the CLI, the player, a test) opens a run around the code of a video that it calls, and gives its own engine capability.
3. A test opens its run in the test: `await using run = await videoRun(await nodeEngine())`. `nodeEngine()` of `@beff/aula/node` gives the root bag of a test: the engine loads one time for each worker, kept in its `runStorage` ([ADR 19](19-capabilities-are-io.md)). It also gives MathJax, which loads at the first formula.
4. aula ships no test-runner entry. `@beff/aula` has two entries: `.` and `./node`.
5. An `m.*` call outside a run is an error that names `videoRun`. There is no fallback engine.

## Consequences

- A test shows where its run starts and ends. Any test runner can run kit tests.
- A module may not make Mobjects at its top level: it does that in a function or in a test.
