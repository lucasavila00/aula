// The compiled WebAssembly of the player.

import { compiledWasm } from "@beff/aula-voice/prepared";

import { fetchPlayerFile } from "../player-file.ts";

/** The compiled module of the WebAssembly file at `url`, with `get` (a `fetch`). */
export const compileWasm = async (url: string, get: (url: string) => Promise<Response>): Promise<WebAssembly.Module> =>
  compiledWasm(await fetchPlayerFile(url, get));
