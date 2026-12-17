// The compile of the core wasm files of the engine. Not in the index: the published types of
// @beff/aula do not name the types of the platform (`URL`, `Response`) that the compile uses.
import { fault } from "./errors.ts";
import type { CoreModule, EngineModules } from "./load.ts";
import { SamplerModule } from "./sampler.ts";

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

/** The core module of the sampler. A bundler finds the file by this URL. */
const SAMPLER = new URL("./generated/sampler.wasm", import.meta.url);

/** The G2P's data files: the prebuilt tables of crates/aula-voice-g2p, copied into `generated/` by
 * `scripts/engine-build.ts`. Each URL is written out, so that a bundler finds the file. */
const G2P_DATA: Readonly<Record<string, URL>> = {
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

/** Reads a file of this package: its bytes in Node, or the response of its download on the page.
 * The entry gives it. */
export type EngineFile = (url: URL) => Promise<Uint8Array<ArrayBuffer> | Response>;

/** The file at `url`: its bytes, or a download that succeeded. */
async function readOk(file: EngineFile, url: URL): Promise<Uint8Array<ArrayBuffer> | Response> {
  const read = await file(url);
  if (!(read instanceof Uint8Array) && !read.ok) throw new Error(`${url.href}: HTTP ${String(read.status)}`);
  return read;
}

/** The compiled core module of the file at `url`. */
async function compile(file: EngineFile, url: URL): Promise<CoreModule> {
  const read = await readOk(file, url);
  if (read instanceof Uint8Array) return WebAssembly.compile(read);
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

/** The sampler module, from the file that `file` reads. */
export async function compileSampler(file: EngineFile): Promise<SamplerModule> {
  const read = await readOk(file, SAMPLER);
  return SamplerModule.instantiate(read instanceof Uint8Array ? read : await read.arrayBuffer());
}

/** The bytes of the G2P data file `name`, from the file that `file` reads. */
export async function readG2pFile(file: EngineFile, name: string): Promise<Uint8Array<ArrayBuffer>> {
  const read = await readOk(file, G2P_DATA[name] ?? fault(`the G2P data has no file ${name}`));
  return read instanceof Uint8Array ? read : new Uint8Array(await read.arrayBuffer());
}
