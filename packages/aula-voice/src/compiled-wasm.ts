// The compile of a WebAssembly file from a server.

/** The compiled module of `response`. A server that does not send `application/wasm` gets a compile of the bytes: the same
 * module. */
export async function compiledWasm(response: Response): Promise<WebAssembly.Module> {
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  return response.headers.get("Content-Type") === "application/wasm"
    ? WebAssembly.compileStreaming(response)
    : WebAssembly.compile(await response.arrayBuffer());
}
