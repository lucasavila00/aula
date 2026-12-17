// The compiled WebAssembly of Phonon's runtime (#1048): the page compiles each build of
// `phonon-tts` one time, and posts the `WebAssembly.Module` to each worker of the pool that asks
// (a shared value of pool-browser.ts), as it does for the engine (`getEngineModulesMemoized`). A
// worker does not fetch or compile the 5 MB file itself. The page gives the file of each build
// (services.ts); phonon-runtime.ts loads the module that the worker gets.

/** The shared name of the compiled module of each build: the one-thread build and the thread build. */
export const PHONON_WASM = { one: "phonon-wasm", threads: "phonon-wasm-threads" } as const;

/** The compiled module of the WebAssembly file at `url`, with `get` (the page's `fetch`). A server
 * that does not send `application/wasm` gets a compile of the bytes: the same module. */
export async function compileWasm(url: string, get: (url: string) => Promise<Response>): Promise<WebAssembly.Module> {
  const response = await get(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  return response.headers.get("Content-Type") === "application/wasm"
    ? WebAssembly.compileStreaming(response)
    : WebAssembly.compile(await response.arrayBuffer());
}

/** The compiled module that the page shared as `name`. Any other value is an error. */
export function sharedModule(value: unknown, name: string): WebAssembly.Module {
  if (value instanceof WebAssembly.Module) return value;
  throw new Error(`the page shared no compiled module ${name}`);
}
