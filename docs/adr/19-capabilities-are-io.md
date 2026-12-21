# ADR 19: A capability is I/O

## Context

A reader must see what a program can do from its entry.

## Decision

### The rule

A capability is I/O. The entry chooses how it is done.

The entry makes the bag one time, with one `Capabilities.create`. No other code makes or changes a bag.

Every other value is a plain function of the bag.

### Values built from I/O

Pass plain data such as the language as parameters. Derive services such as the engine, pool and narrator from the bag. Only the synchronous authoring API reads the engine from the [open run](18-local-video-run.md).

### How a value is kept

Use [once](../../packages/aula-engine/src/run-storage.ts) to keep a value for the run. Name the function `get<Name>Memoized` and include the arguments in its storage key, for example `tagger:pt-BR`. Concurrent callers share the promise, including a rejection.

The [engine loader](../../packages/aula-engine/src/load.ts) also stores the resolved client under `engine:loaded` so synchronous callers can read it with `getEngine(capabilities)`.

`runStorage` is in memory. It lives for one run. A value that must outlive the run is a file.

### A test

```ts
await using runStorage = memoryStorage();
const capabilities = { assets: fixtureAssets(), clock: countingClock(), runStorage };
expect(await getEngineMemoized(capabilities)).toBe(await getEngineMemoized(capabilities));
```

A test fakes only I/O. It never fakes a built value.

For values with a shorter lifetime, use a [local lazy scope](17-lazy-scope.md).
