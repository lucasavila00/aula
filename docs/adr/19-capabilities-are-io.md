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

### The entries of the server code

Two entries of the [Worker](../../packages/aula-cloud-worker/README.md) of aula-cloud have a `runStorage`:

| Entry | The run |
| --- | --- |
| A page request | From the request to its answer |
| A call of the agent tool `list` | From the call to its answer |

Each one makes its bag with `createRequest` and has its own `runStorage`. Two requests thus share no value. The code that writes calls the functions that do not use `runStorage`, because it must read the newest value.

### A test

```ts
await using runStorage = memoryStorage();
const capabilities = { assets: fixtureAssets(), clock: countingClock(), runStorage };
expect(await getEngineMemoized(capabilities)).toBe(await getEngineMemoized(capabilities));
```

A test fakes only I/O. It never fakes a built value.

For values with a shorter lifetime, use a [local lazy scope](17-lazy-scope.md).
