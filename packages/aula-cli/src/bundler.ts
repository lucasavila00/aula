// The bundler capability (`Bundler`) and the workspace tree (`diskTree`) of `aula build` and
// `aula check`.
//
// `getBundlerMemoized` is the bundler of the run, kept in its `runStorage`: it loads esbuild on the
// first build, and the close of the run stops it, also after an error.
// `diskTree` reads workspace files relative to `folder` (so source maps stay
// workspace-relative and never leak local disk paths); its `diskPath` is that of
// aula-project/program, the one `aula export` uses, so a package in `node_modules` is the
// copy the host really loaded in every command.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine";

import type { Bundler, Tree } from "aula-project";
import { diskPath } from "aula-project/program";
import type { FsCapability } from "aula-voice/program";

import type { Esbuild, RepositoryModulesCapability } from "./capabilities.ts";

/** The bundler of this run: esbuild-wasm, stopped when the run closes. */
export function getBundlerMemoized(
  capabilities: Capabilities<RepositoryModulesCapability | RunStorageCapability>,
): Bundler {
  return once(capabilities, "bundler", (): Bundler & AsyncDisposable => {
    let loaded: Promise<Esbuild> | null | undefined = null;
    const esbuild = (): Promise<Esbuild> => (loaded ??= capabilities.repositoryModules.esbuild());
    return {
      build: async (options) => (await esbuild()).build(options),
      [Symbol.asyncDispose]: async () => {
        if (loaded != null) await (await loaded).stop();
      },
    };
  });
}

/** A `Tree` backed by `folder` on disk, plus `diskPath` to map workspace-relative paths (the
 * `diskPath` of aula-project/program) to their absolute paths. */
export interface DiskTree extends Tree {
  diskPath(virtualPath: string): string;
}

/** Reads workspace files relative to `folder`. */
export function diskTree(capabilities: Capabilities<FsCapability | RunStorageCapability>, folder: string): DiskTree {
  const repository = path.resolve(folder);
  const resolve = (virtualPath: string): string => diskPath(capabilities, repository, virtualPath);

  return {
    diskPath: resolve,
    read: async (file) => {
      const full = resolve(file);
      const isFile = capabilities.fs.existsSync(full) && (await capabilities.fs.stat(full)).isFile();
      return isFile ? capabilities.fs.readFile(full, "utf8") : null;
    },
  };
}
