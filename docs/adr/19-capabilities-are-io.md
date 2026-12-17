# ADR 19: A capability is I/O

## Context

The bags held much more than I/O. About 60 capability ids existed. Most were values that code builds from I/O (`getEngine`, `getTagger`, `pool`) or plain data (`language`, `voices`). Code below the entry made new bags to pass an argument down. A reader could not tell what a program can do from its entry.

## Decision

### The rule

A capability is I/O. The entry chooses how it is done.

The entry makes the bag one time, with one `Capabilities.create`. No other code makes or changes a bag.

Every other value is a plain function of the bag.

### What is a capability

| Capability | What it does | Node CLI | Browser page |
| --- | --- | --- | --- |
| `fs` | Reads and writes files | `node:fs` | — |
| `http` | Fetches from the network | `fetch` | `fetch` |
| `assets` | Gives aula's own files | the cache folder | `caches` |
| `clock` | Gives the time, waits | `performance`, `setTimeout` | the same |
| `log` | Prints lines | stdout, stderr | the console |
| `env` | Gives the folders and the cores | `process`, `os` | — |
| `spawn` | Runs a program | `child_process` | — |
| `thread` | Starts a worker | `worker_threads` | `Worker` |
| `narrator` | Speaks a cue | a pool of workers | a port to the page |
| `tex`, `phonon` | Load MathJax and Phonon | `require` | `import()` |
| `document`, `audio`, `settings`, `page` | The page | — | `window` |
| `runStorage` | Keeps values for one run | a `Map` | a `Map` |

### What is not a capability

| Before | After |
| --- | --- |
| `getEngine`, `getG2p`, `getTagger`, `getSampler` | `getEngineMemoized(capabilities)`, `getG2pMemoized(capabilities)`, `getTaggerMemoized(capabilities, language)`, `getSamplerMemoized(capabilities)` |
| `pool`, `timer`, `freeMemory` | `getPoolMemoized(capabilities)` (the cores and the free memory are in `env`) |
| `sourceMaps`, the bundler | `getSourceMapsMemoized(capabilities)`, `getBundlerMemoized(capabilities)` |
| `language`, `voices`, `browser`, `isolationFailed` | one `site` object, passed as a parameter |
| `lazies` | `runStorage` |

### How a value is kept

```ts
export function getEngineMemoized(capabilities: Capabilities<AssetsCapability | RunStorageCapability>): Promise<EngineClient> {
  return once(capabilities, "engine", () => loadEngine(capabilities));
}
```

A function of the bag that keeps its value with `once` is named `get<Name>Memoized`.

`once(capabilities, key, make)` gets the key from `capabilities.runStorage`. On a miss, it makes the value and keeps it. A kept promise shares one load and keeps a failure. The key is the name of the value and its arguments (`tagger:pt-BR`).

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
