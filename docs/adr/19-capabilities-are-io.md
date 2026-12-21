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

```ts
export function getEngineMemoized(capabilities: Capabilities<AssetsCapability | RunStorageCapability>): Promise<EngineClient> {
  return once(capabilities, "engine", () => loadEngine(capabilities));
}
```

A function of the bag that keeps its value with `once` is named `get<Name>Memoized`.

`once(capabilities, key, make)` gets the key from `capabilities.runStorage`. On a miss, it makes the value and keeps it. A kept promise shares one load and keeps a failure. The key is the name of the value and its arguments (`tagger:pt-BR`).

A sync function cannot await a kept promise. `getEngineMemoized` also keeps the loaded engine under a second key, and `getEngine(capabilities)` reads that key.

`runStorage` is in memory. It lives for one run. A value that must outlive the run is a file.

### A test

```ts
await using runStorage = memoryStorage();
const capabilities = { assets: fixtureAssets(), clock: countingClock(), runStorage };
expect(await getEngineMemoized(capabilities)).toBe(await getEngineMemoized(capabilities));
```

A test fakes only I/O. It never fakes a built value.

For values with a shorter lifetime, use a [local lazy scope](17-lazy-scope.md).
