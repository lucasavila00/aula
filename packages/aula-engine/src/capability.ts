// The root capabilities of each program whose types name the platform (`AbortSignal`,
// `Response`), and the files of this package that `assets` reads. Not in the index: the published
// types of @beff/aula do not name the types of the platform.

import type { Capability } from "@beff/diy";

/** Time. `now()`: milliseconds, monotonic. `wall()`: the milliseconds of the wall clock
 * (`Date.now`). `after(seconds, then)`: calls `then` then, unless it is disposed first. */
export interface Clock {
  now(): number;
  wall(): number;
  readonly after: (seconds: number, then: () => void) => Disposable;
}
export type ClockCapability = Capability<"clock", Clock>;

/** The network: the part of `fetch` that aula uses. */
export type Http = (
  url: string,
  init?:
    | {
        readonly headers?: Record<string, string> | null | undefined;
        /** Stops the request. */
        readonly signal?: AbortSignal | null | undefined;
        /** `no-store`: the request does not read or write the HTTP cache of the browser. */
        readonly cache?: "no-store" | null | undefined;
      }
    | null
    | undefined,
) => Promise<Response>;
export type HttpCapability = Capability<"http", Http>;

/** The core module of the sampler. A bundler finds the file by this URL. */
export const SAMPLER = new URL("./generated/sampler.wasm", import.meta.url);
