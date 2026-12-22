// The cloud component (crates/aula-cloud, the world `cloud` of engine.wit): everything that the
// aula-cloud Worker needs of the engine, and nothing else. It runs the same Rust as the engine.
// The entry of the platform (worker.ts in workerd, node.ts in Node) gives its compiled core
// module. A new need of the Worker is a new function of the world `cloud`.
import { diagnosticErrors } from "../engine-errors.ts";
import { fault } from "../errors.ts";
import type { CoreModule } from "../load.ts";
import { instantiate, type Root } from "./generated/aula-cloud.js";

/** The functions of the cloud component. A WIT `result` error throws its diagnostic as an
 * AulaError, as the engine does. */
export type CloudClient = Pick<
  Root,
  "cacheControl" | "diffSnapshots" | "hostedOrigin" | "hostedSha256" | "localVoices" | "namedFiles" | "sentenceTexts"
>;

/** The part of the WebAssembly API that the load uses (the lib of this package has none). */
declare const WebAssembly: { Module: abstract new (...args: never[]) => CoreModule };

/** A new instance of the cloud component from its compiled core module `core` (a
 * `WebAssembly.Module`). */
export async function cloudClient(core: unknown): Promise<CloudClient> {
  if (!(core instanceof WebAssembly.Module)) fault("the cloud component has no compiled core module");
  // jco's `instantiate` gives the root, or a promise of it when the core module comes from a
  // promise, as here.
  const root = await Promise.resolve(instantiate(async () => core, { "aula:engine/types": {} }));
  const surface = diagnosticErrors(new WeakSet());
  return surface({
    cacheControl: (path, signedIn) => root.cacheControl(path, signedIn),
    diffSnapshots: (base, head) => root.diffSnapshots(base, head),
    hostedOrigin: () => root.hostedOrigin(),
    hostedSha256: (key) => root.hostedSha256(key),
    localVoices: (tag) => root.localVoices(tag),
    sentenceTexts: (words, starts) => root.sentenceTexts(words, starts),
    namedFiles: (files) => root.namedFiles(files),
  });
}
