// The cloud component in Node (the default condition of `aula-engine/cloud`): the tests of the
// aula-cloud Worker run it here. It compiles the core module from its file.
import { readFile } from "node:fs/promises";

import type { CoreModule } from "../load.ts";
import { type CloudClient, cloudClient } from "./client.ts";

export type { CloudClient } from "./client.ts";

/** The part of the WebAssembly API that this entry uses (the lib of this package has none). */
declare const WebAssembly: { compile(bytes: Uint8Array): Promise<CoreModule> };

let loaded: Promise<CloudClient> | null | undefined;

/** A new instance of the cloud component, compiled from its file. */
async function load(): Promise<CloudClient> {
  const bytes = await readFile(new URL("./generated/aula-cloud.core.wasm", import.meta.url));
  return cloudClient(await WebAssembly.compile(bytes));
}

/** The cloud component of this process: one instance, made on the first call. */
export function cloud(): Promise<CloudClient> {
  loaded ??= load();
  return loaded;
}
