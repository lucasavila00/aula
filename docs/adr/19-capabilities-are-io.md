# ADR 19: A capability is I/O

## Context

A reader must see what a program can do from its entry.

## Decision

### The rule

A capability is I/O. The entry chooses how it is done.

The entry makes the bag one time, with one `Capabilities.create`. No other code makes or changes a bag.

Every other value is a plain function of the bag.

### What is not a capability

The `Capability<"…">` types are the list of the capabilities. A value that code builds from I/O is a function of the bag, not a capability:

- the parts of the engine: `getEngineModulesMemoized`, `getG2pMemoized`, `getTaggerMemoized`, `getSamplerMemoized`, `getLexiconMemoized`, `getCatalogMemoized`;
- the pool: `getPoolMemoized` (the cores and the free memory are in `env`);
- the build: `getBundlerMemoized`, `getSourceMapsMemoized`, `getDeclaredRepositoryMemoized`, `getBuildClientMemoized`, `getCueBuildMemoized`;
- the narrators and voices: `getAulaVoiceNarratorMemoized`, `getPageNarratorMemoized`, `getPhononNarratorMemoized`, `getPhononModelMemoized`, `getVoiceLoadsMemoized`;
- the pictures of the page: `getStillsMemoized`, `getSlidesMemoized`.

Plain data (the language, the voices of a site) is a parameter.

A built value is never a parameter. The engine is a function of the bag, as each other built value. Async code calls `await getEngineMemoized(capabilities)`. Sync code calls `getEngine(capabilities)`: it reads the loaded engine from `runStorage`, and it is an error if the entry did not await the load. Only the sync authoring API of `@beff/aula` cannot take the bag: it reads the engine from the private global of the open run ([ADR 18](18-local-video-run.md)).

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

## Consequences

- DIY does not change. No lint rule and no test checks this rule.
- [ADR 17](17-lazy-scope.md): a value of the run is kept in `capabilities.runStorage`; `Lazy.scope` is only local.
