// The bundler of the run: esbuild (WebAssembly), which the entry starts (`EsbuildCapability`).

import type { Capabilities, Capability } from "@beff/diy";
import type { BuildOptions, BuildResult } from "esbuild-wasm";

import { once, type RunStorageCapability } from "aula-engine";

/** What the bundler uses of `esbuild-wasm`. */
type Esbuild = Pick<typeof import("esbuild-wasm"), "build" | "stop">;

/** Starts esbuild. */
export type EsbuildCapability = Capability<"esbuild", () => Promise<Esbuild>>;

interface Bundler extends AsyncDisposable {
  build(options: BuildOptions & { write: false }): Promise<BuildResult<BuildOptions & { write: false }>>;
}

/** The bundler of this run, kept in its `runStorage`: it starts esbuild on the first build, and the
 * close of the run stops it, also after an error. */
export function getBundlerMemoized(capabilities: Capabilities<EsbuildCapability | RunStorageCapability>): Bundler {
  return once(capabilities, "bundler", (): Bundler => {
    let started: Promise<Esbuild> | null | undefined = null;
    const esbuild = (): Promise<Esbuild> => (started ??= capabilities.esbuild());
    return {
      build: async (options) => (await esbuild()).build(options),
      [Symbol.asyncDispose]: async () => {
        if (started != null) await (await started).stop();
      },
    };
  });
}
