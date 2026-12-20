// The capabilities of the Worker (ADR 19): the clock and the network. workerd calls several
// entries: the `fetch` handler (index.ts), and the Durable Objects and the entrypoints (build.ts,
// narration-worker.ts). Each makes the bag one time with `create` and passes it down. This is the
// only file of the Worker that touches `Date` and `fetch` (oxlint.config.ts).

import type { Capabilities, Capability } from "@beff/diy";
import type { Clock } from "aula-engine/capability";

/** The wall clock: `wall()` gives its milliseconds (`Date.now`). */
export type WallClockCapability = Capability<"clock", Pick<Clock, "wall">>;
/** The network: the `fetch` of workerd. */
export type FetchCapability = Capability<"http", typeof fetch>;

/** The bag of an entry: the clock and the network of workerd. */
export const create = (): Capabilities<WallClockCapability | FetchCapability> => ({
  clock: { wall: () => Date.now() },
  http: (input, init) => fetch(input, init),
});

/** The ISO 8601 text of the time `ms` (milliseconds since 1970, UTC). */
export const isoTime = (ms: number): string => new Date(ms).toISOString();

/** The milliseconds of the time text `text`, or NaN when it is not a time. */
export const parseTime: (text: string) => number = Date.parse;
