// The compile of a WebAssembly file from a server.

import { fileResponse } from "./load-file.ts";

/** The compiled module of `response`. A server that does not send `application/wasm` gets a compile of the bytes: the same
 * module. */
export async function compiledWasm(response: Response): Promise<WebAssembly.Module> {
  return fileResponse(response).headers.get("Content-Type") === "application/wasm"
    ? WebAssembly.compileStreaming(response)
    : WebAssembly.compile(await response.arrayBuffer());
}
