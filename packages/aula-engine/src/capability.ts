// The root capabilities of each program whose types name the platform (`AbortSignal`,
// `Response`), and the files of this package that `assets` reads. Not in the index: the published
// types of @beff/aula do not name the types of the platform.

import type { Capability } from "@beff/diy";

/** Time. `now()`: milliseconds, monotonic. `wall()`: the milliseconds of the wall clock
 * (`Date.now`). `after(seconds, then)`: calls `then` then, unless it is disposed first. */
export interface Clock {
  now(): number;
  wall(): number;
  after(seconds: number, then: () => void): Disposable;
}
export type ClockCapability = Capability<"clock", Clock>;

/** Output lines: `out` and `write` to stdout, `err` to stderr. `progress` says what a long
 * command does now, and is there only when someone reads it. On a terminal, `line` replaces itself, and a nullish
 * value clears it. For a server that builds, each one is a line of stdout. */
export interface Log {
  out(line: string): void;
  write(text: string): void;
  err(line: string): void;
  progress?: ((line: string | null | undefined) => void) | null | undefined;
  /** What one long part of a command did. It is there only for a server that builds, and it prints a line only after some
   * seconds with no other one. */
  working?: ((line: string) => void) | null | undefined;
}
export type LogCapability = Capability<"log", Log>;

/** The network: the part of `fetch` that aula uses. A request with a `method` and a `body` is the
 * request of `aula narrate` to the narration service of the host: only the CLI sends one. */
export type Http = (
  url: string,
  init?:
    | {
        readonly headers?: Record<string, string> | null | undefined;
        readonly method?: "GET" | "POST" | "PUT" | null | undefined;
        readonly body?: Uint8Array<ArrayBuffer> | string | null | undefined;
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
