# ADR 17: Large resources load through one lazy scope

## Context

The TypeScript of aula loads its large resources (the engine, the G2P data, the taggers, MathJax, the sampler, the voice models, esbuild) on their first use. Each place does this with its own code: a module `let x` with `x ??= load()`, a `Map` of promises, a pair of `useX()` and `initX()` functions that the caller must call in the correct order, or a `stop()` function. [#1674](https://github.com/lucasavila00/aula/issues/1674) found 20 such places. Each one has its own rules for a failed load and for the close, and the caller must know them.

## Decision

1. **One scope for each entry.** An entry (the CLI, a worker, the page) makes one `Lazy.scope()` with `await using` (`packages/aula-engine/src/lazy.ts`). It makes each lazy resource from that scope and gives it to the code as a capability.
2. **Three kinds of lazy.** `async` gives one promise. `keyed` gives one promise for each key (a string, a number or a symbol). `sync` gives one value.
3. **The rules are the same for each lazy:**
   - `make` runs one time, on the first call. A call before the first one settles gets the same promise.
   - A rejection (a thrown error for `sync`) is kept. A later call gets it again, and `make` does not run again.
   - The close waits for each pending `make`. Then it closes each made value (`Symbol.asyncDispose`, else `Symbol.dispose`), newest first.
   - A call after the close throws.
4. **No global state.** A scope holds only what its lazies made.
5. **The scope is not part of DIY.** DIY's `Capabilities` stays only about capability bags. The scope gives plain functions that go into a bag. If other projects use it, it can become a library of its own.

## Consequences

- The sub-issues [#1687](https://github.com/lucasavila00/aula/issues/1687) to [#1692](https://github.com/lucasavila00/aula/issues/1692) move the places of #1674 to the scope.
- A bag cannot refer to itself in TypeScript: `const bag = { getG2p: lazies.async(async () => g2p(await bag.getEngine())), ... }` does not compile. Use one `const` for each lazy, and make the bag from them.
- The engine is a capability: each entry makes `getEngine` from its scope. Until the G2P data and the taggers are capabilities too ([#1689](https://github.com/lucasavila00/aula/issues/1689)), `aula-engine/src/load.ts` has one scope for them, which it never closes. It keeps their data for each engine client.
