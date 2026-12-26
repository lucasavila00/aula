// The compiled WebAssembly of the player.

import { fetchPlayerFile } from "../player-file.ts";

/** The compiled module of the WebAssembly file at `url`, with `get` (a `fetch`). A server
 * that does not send `application/wasm` gets a compile of the bytes: the same module. */
export async function compileWasm(url: string, get: (url: string) => Promise<Response>): Promise<WebAssembly.Module> {
  const response = await fetchPlayerFile(url, get);
  return response.headers.get("Content-Type") === "application/wasm"
    ? WebAssembly.compileStreaming(response)
    : WebAssembly.compile(await response.arrayBuffer());
}
