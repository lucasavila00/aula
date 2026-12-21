// The capabilities of the Worker (ADR 19): the clock, the network and the bindings of workerd.
// workerd calls several entries: the `fetch` handler (index.ts), and the Durable Objects and the
// entrypoints (build.ts, narration-worker.ts). Each makes the bag one time with `create` and
// passes it down. A page request and a call of the tool `list` are entries too: each makes its bag
// with `createRequest`, with its own `runStorage`. This is the only file of the Worker that touches `Date` and `fetch`
// (oxlint.config.ts).

import type { Capabilities, Capability } from "@beff/diy";
import type { Clock } from "aula-engine/capability";
import type { RunStorage, RunStorageCapability } from "aula-engine/run-storage";

import type { Env } from "./env.ts";

/** The wall clock: `wall()` gives its milliseconds (`Date.now`). */
export type WallClockCapability = Capability<"clock", Pick<Clock, "wall">>;
/** The network: the `fetch` of workerd. */
export type FetchCapability = Capability<"http", typeof fetch>;
/** The bindings of workerd: D1, R2, KV, the Durable Objects and the vars. */
export type BindingsCapability = Capability<"bindings", Env>;

/** The bag of an entry: the clock, the network and the bindings of workerd. */
export const create = (env: Env): Capabilities<WallClockCapability | FetchCapability | BindingsCapability> => ({
  clock: { wall: () => Date.now() },
  http: (input, init) => fetch(input, init),
  bindings: env,
});

/** The bag of an entry that lives for one request: a page request, or a call of the tool `list`.
 * The entry opens `runStorage` with `await using`. The lazies (`get<Name>Memoized`) keep in it what
 * the request read. */
export const createRequest = (
  env: Env,
  runStorage: RunStorage,
): Capabilities<WallClockCapability | FetchCapability | BindingsCapability | RunStorageCapability> => ({
  clock: { wall: () => Date.now() },
  http: (input, init) => fetch(input, init),
  bindings: env,
  runStorage,
});

/** The ISO 8601 text of the time `ms` (milliseconds since 1970, UTC). */
export const isoTime = (ms: number): string => new Date(ms).toISOString();

/** The milliseconds of the time text `text`, or NaN when it is not a time. */
export const parseTime: (text: string) => number = Date.parse;
