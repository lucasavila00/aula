// The engine as a capability of an entry (the CLI, a worker, the page, a test setup), and the
// compile of its core wasm files. Not in the index: the published types of @beff/aula do not
// name `@beff/diy` or the types of the platform (`URL`, `Response`).
import type { Capability } from "@beff/diy";

import { fault } from "./errors.ts";
import type { CoreModule, EngineClient, EngineModules } from "./load.ts";

/** The part of the WebAssembly API that the compile uses: the lib of this package (es2024, Node)
 * has no WebAssembly types, and it runs in Node and in the browser. */
declare const WebAssembly: {
  compile(bytes: Uint8Array | ArrayBuffer): Promise<CoreModule>;
  compileStreaming(source: Response): Promise<CoreModule>;
};

/** The core wasm files of the component, by the name that jco gives them: the engine with
 * eSpeak NG plugged in (scripts/engine-build.ts). Each URL is written out, so that a bundler
 * finds the file. */
const CORE: Readonly<Record<string, URL>> = {
  "aula.core.wasm": new URL("./generated/aula.core.wasm", import.meta.url),
  "aula.core2.wasm": new URL("./generated/aula.core2.wasm", import.meta.url),
  "aula.core3.wasm": new URL("./generated/aula.core3.wasm", import.meta.url),
  "aula.core4.wasm": new URL("./generated/aula.core4.wasm", import.meta.url),
  "aula.core5.wasm": new URL("./generated/aula.core5.wasm", import.meta.url),
  "aula.core6.wasm": new URL("./generated/aula.core6.wasm", import.meta.url),
  "aula.core7.wasm": new URL("./generated/aula.core7.wasm", import.meta.url),
  "aula.core8.wasm": new URL("./generated/aula.core8.wasm", import.meta.url),
};

/** The engine as a capability: each entry makes it one time, on the first call. */
export type EngineCapability = Capability<"getEngine", () => Promise<EngineClient>>;

/** The compiled core modules of the engine as a capability: the main thread and the page make
 * them one time, on the first call, for their workers. */
export type EngineModulesCapability = Capability<"getEngineModules", () => Promise<EngineModules>>;

/** Reads a file of this package: its bytes in Node, or the response of its download on the page.
 * The entry gives it. */
export type EngineFile = (url: URL) => Promise<Uint8Array<ArrayBuffer> | Response>;

/** The compiled core module of the file at `url`. */
async function compile(file: EngineFile, url: URL): Promise<CoreModule> {
  const read = await file(url);
  if (read instanceof Uint8Array) return WebAssembly.compile(read);
  if (!read.ok) throw new Error(`${url.href}: HTTP ${String(read.status)}`);
  return read.headers.get("Content-Type") === "application/wasm"
    ? WebAssembly.compileStreaming(read)
    : WebAssembly.compile(await read.arrayBuffer());
}

/** Compiles each core module of the engine from the files that `file` reads. */
export async function compileEngine(file: EngineFile): Promise<EngineModules> {
  const names = Object.keys(CORE);
  const compiled = await Promise.all(
    names.map(async (name) => compile(file, CORE[name] ?? fault(`the engine component has no core file ${name}`))),
  );
  return Object.fromEntries(names.map((name, i) => [name, compiled[i]]));
}
