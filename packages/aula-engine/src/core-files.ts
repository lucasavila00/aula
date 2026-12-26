// The files of the engine component. They are apart from the sampler (capability.ts): a page has
// the sampler and no engine, so its code names none of these files.

import { BROWSER_VOICE } from "./browser-voice.ts";
import { SAMPLER } from "./capability.ts";

/** The core wasm files of the engine component, by the name that jco gives them (scripts/engine-build.ts).
 * Each URL is written out, so that a bundler finds the file. */
export const CORE: Readonly<Record<string, URL>> = {
  "aula.core.wasm": new URL("./generated/aula.core.wasm", import.meta.url),
  "aula.core2.wasm": new URL("./generated/aula.core2.wasm", import.meta.url),
  "aula.core3.wasm": new URL("./generated/aula.core3.wasm", import.meta.url),
};

/** Each wasm file of this package (`assets.wasm`), by its name: the engine's core modules, the sampler and the voice of a live page. */
export const WASM_FILES: Readonly<Record<string, URL>> = {
  ...CORE,
  "sampler.wasm": SAMPLER,
  "browser-voice.wasm": BROWSER_VOICE,
};
