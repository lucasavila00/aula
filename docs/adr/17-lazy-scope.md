# ADR 17: Large resources load through one lazy scope

## Context

The TypeScript of aula loads its large resources (the engine, the G2P data, the taggers, MathJax, the sampler, the voice models, esbuild) on their first use. Each place does this with its own code: a module `let x` with `x ??= load()`, a `Map` of promises, a pair of `useX()` and `initX()` functions that the caller must call in the correct order, or a `stop()` function. [#1674](https://github.com/lucasavila00/aula/issues/1674) found 20 such places. Each one has its own rules for a failed load and for the close, and the caller must know them.

## Decision

1. **A value of the run is kept in `capabilities.runStorage`; `Lazy.scope` is only local.** A value that lives as long as the run (the engine, a tagger, a voice model) is kept with `once(capabilities, key, make)` in the run storage of the entry ([ADR 19](19-capabilities-are-io.md)). An owner opens a `Lazy.scope()` with `await using` (`packages/aula-engine/src/lazy.ts`) only for values of a shorter lifetime. A scope is never in a bag.
2. **Three kinds of lazy.** `async` gives one promise. `keyed` gives one promise for each key (a string, a number or a symbol). `sync` gives one value.
3. **The rules are the same for each lazy:**
   - `make` runs one time, on the first call. A call before the first one settles gets the same promise.
   - A rejection (a thrown error for `sync`) is kept. A later call gets it again, and `make` does not run again.
   - The close waits for each pending `make`. Then it closes each made value (`Symbol.asyncDispose`, else `Symbol.dispose`), newest first.
   - A call after the close throws.
4. **No global state.** A scope holds only what its lazies made.
5. **DIY does not change.** If other projects use the scope, it can become a library of its own.

## Consequences

- The sub-issues [#1687](https://github.com/lucasavila00/aula/issues/1687) to [#1692](https://github.com/lucasavila00/aula/issues/1692) move the places of #1674 to the scope.
- A value of the run is kept in `capabilities.runStorage`; `Lazy.scope` is only local. The engine, its G2P data and its taggers are plain functions of the bag: `getEngineMemoized(capabilities)`, `getG2pMemoized(capabilities)`, `getTaggerMemoized(capabilities, language)`.
