# ADR 17: A local scope owns lazy values with a shorter lifetime

## Context

The TypeScript of aula loads its large resources (the engine, the English G2P, the taggers, MathJax, the sampler, the voice models, esbuild) on their first use.

## Decision

1. **A value of the run is kept in `capabilities.runStorage`; `Lazy.scope` is only local.** Keep the engine and models in [run storage](19-capabilities-are-io.md). Open a [Lazy.scope()](../../packages/aula-engine/src/lazy.ts) with `await using` for values that can close sooner, such as the [chapters of a loaded workspace](16-lazy-entries.md). A scope is never in a bag.
2. **Three kinds of lazy.** `async` gives one promise. `keyed` gives one promise for each key (a string, a number or a symbol). `sync` gives one value.
3. **The rules are the same for each lazy:**
   - `make` runs one time, on the first call. A call before the first one settles gets the same promise.
   - A rejection (a thrown error for `sync`) is kept. A later call gets it again, and `make` does not run again.
   - The close waits for each pending `make`. Then it closes each made value (`Symbol.asyncDispose`, else `Symbol.dispose`), newest first.
   - A call after the close throws.
4. **No global state.** A scope holds only what its lazies made.
