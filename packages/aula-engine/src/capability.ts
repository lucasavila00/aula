// The root capabilities of each program whose types name the platform (`AbortSignal`,
// `Response`), and the files of this package that `assets` reads. Not in the index: the published
// types of @beff/aula do not name the types of the platform.

import type { Capability } from "@beff/diy";

/** Time. `now()`: milliseconds, monotonic. `wall()`: the milliseconds of the wall clock
 * (`Date.now`). `timeout(seconds)`: an AbortSignal that fires then. `pause()`: a promise that
 * settles after the event loop ran (the long work of the main thread pauses so that the worker
 * pool can answer its workers). `after(seconds, then)`: calls `then` then, unless it is disposed
 * first. */
export interface Clock {
  now(): number;
  wall(): number;
  timeout(seconds: number): AbortSignal;
  pause(): Promise<void>;
  after(seconds: number, then: () => void): Disposable;
}
export type ClockCapability = Capability<"clock", Clock>;

/** Output lines: `out` and `write` to stdout, `err` to stderr. `progress` is there only when
 * stderr is a terminal: it writes `line` as one line that replaces itself, and a nullish value
 * clears it. */
export interface Log {
  out(line: string): void;
  write(text: string): void;
  err(line: string): void;
  progress?: ((line: string | null | undefined) => void) | null | undefined;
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
      }
    | null
    | undefined,
) => Promise<Response>;
export type HttpCapability = Capability<"http", Http>;

/** The core wasm files of the engine component, by the name that jco gives them: the engine with
 * eSpeak NG plugged in (scripts/engine-build.ts). Each URL is written out, so that a bundler
 * finds the file. */
export const CORE: Readonly<Record<string, URL>> = {
  "aula.core.wasm": new URL("./generated/aula.core.wasm", import.meta.url),
  "aula.core2.wasm": new URL("./generated/aula.core2.wasm", import.meta.url),
  "aula.core3.wasm": new URL("./generated/aula.core3.wasm", import.meta.url),
  "aula.core4.wasm": new URL("./generated/aula.core4.wasm", import.meta.url),
  "aula.core5.wasm": new URL("./generated/aula.core5.wasm", import.meta.url),
  "aula.core6.wasm": new URL("./generated/aula.core6.wasm", import.meta.url),
  "aula.core7.wasm": new URL("./generated/aula.core7.wasm", import.meta.url),
  "aula.core8.wasm": new URL("./generated/aula.core8.wasm", import.meta.url),
};

/** The core module of the sampler. A bundler finds the file by this URL. */
export const SAMPLER = new URL("./generated/sampler.wasm", import.meta.url);

/** The G2P's data files: the prebuilt tables of crates/aula-voice-g2p, copied into `generated/` by
 * `scripts/engine-build.ts`. Each URL is written out, so that a bundler finds the file. */
export const G2P_DATA: Readonly<Record<string, URL>> = {
  "gb_gold.bin": new URL("./generated/gb_gold.bin", import.meta.url),
  "gb_silver.bin": new URL("./generated/gb_silver.bin", import.meta.url),
  "spacy_en.bin": new URL("./generated/spacy_en.bin", import.meta.url),
  "tagger.bin": new URL("./generated/tagger.bin", import.meta.url),
  "symbols.bin": new URL("./generated/symbols.bin", import.meta.url),
  "spacy_pt.bin": new URL("./generated/spacy_pt.bin", import.meta.url),
  "spacy_es.bin": new URL("./generated/spacy_es.bin", import.meta.url),
};

/** The names of the G2P data files. */
export const G2P_FILES: readonly string[] = Object.keys(G2P_DATA);

/** Each wasm file of this package (`assets.wasm`): the engine's core modules and the sampler. */
export const WASM_FILES: readonly URL[] = [...Object.values(CORE), SAMPLER];

/** Each data file of this package (`assets.packaged`): the G2P data. */
export const PACKAGED_FILES: readonly URL[] = Object.values(G2P_DATA);
