// The compiled WebAssembly of the player: the page compiles each file one time, and posts the
// `WebAssembly.Module` to each worker of the pool that asks (a shared value of pool-browser.ts).

import { fetchPlayerFile } from "../player-file.ts";

/** The compiled module of the WebAssembly file at `url`, with `get` (the page's `fetch`). A server
 * that does not send `application/wasm` gets a compile of the bytes: the same module. */
export async function compileWasm(url: string, get: (url: string) => Promise<Response>): Promise<WebAssembly.Module> {
  const response = await fetchPlayerFile(url, get);
  return response.headers.get("Content-Type") === "application/wasm"
    ? WebAssembly.compileStreaming(response)
    : WebAssembly.compile(await response.arrayBuffer());
}

/** The compiled module that the page shared as `name`. Any other value is an error. */
export function sharedModule(value: unknown, name: string): WebAssembly.Module {
  if (value instanceof WebAssembly.Module) return value;
  throw new Error(`the page shared no compiled module ${name}`);
}
