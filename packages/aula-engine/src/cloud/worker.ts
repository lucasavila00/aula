// The cloud component in a Cloudflare Worker (the `workerd` condition of `aula-engine/cloud`):
// Wrangler compiles the `.wasm` import to a `WebAssembly.Module` with its CompiledWasm rule.
import { type CloudClient, cloudClient } from "./client.ts";
import core from "./generated/aula-cloud.core.wasm";

export type { CloudClient } from "./client.ts";

let loaded: Promise<CloudClient> | null | undefined;

/** The cloud component of this isolate: one instance, made on the first call. */
export function cloud(): Promise<CloudClient> {
  loaded ??= cloudClient(core);
  return loaded;
}
