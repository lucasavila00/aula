// The Node-side bundler capability (`Bundler`) and workspace tree (`nodeTree`) shared by
// `aula build`, `aula dev` and `aula check` (series repositories).
//
// `getBundlerMemoized` is the bundler of the run, kept in its `runStorage`: it loads esbuild on the
// first build, and the close of the run stops it, also after an error.
// `nodeTree` reads workspace files relative to `folder` (so source maps stay
// workspace-relative and never leak local disk paths); its `diskPath` is the `diskPath` of
// aula-project/node, the one `aula export` uses, so a package in `node_modules` is the
// copy the host really loaded in every command. A package that is a link to a folder in
// `folder` has the real path of that folder (`real`, #1072).

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine";

import type { Bundler, Tree } from "aula-project";
import { diskPath } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

import type { Esbuild, RepositoryModulesCapability } from "./capabilities.ts";

/** A Node `Bundler` that builds with the esbuild that `load` gives, loaded on its first build.
 * Its close stops that esbuild. */
export function nodeBundler(load: () => Promise<Esbuild>): Bundler & AsyncDisposable {
  let loaded: Promise<Esbuild> | null | undefined = null;
  const esbuild = (): Promise<Esbuild> => (loaded ??= load());
  return {
    build: async (options) => (await esbuild()).build(options),
    [Symbol.asyncDispose]: async () => {
      if (loaded != null) await (await loaded).stop();
    },
  };
}

/** The bundler of this run: esbuild-wasm, stopped when the run closes. */
export function getBundlerMemoized(
  capabilities: Capabilities<RepositoryModulesCapability | RunStorageCapability>,
): Bundler {
  return once(capabilities, "bundler", () => nodeBundler(() => capabilities.repositoryModules.esbuild()));
}

/** A `Tree` backed by `folder` on disk, plus `diskPath` to map workspace-relative paths (the
 * `diskPath` of aula-project/node) to their absolute paths. */
export interface NodeTree extends Tree {
  diskPath(virtualPath: string): string;
}

/** Reads workspace files relative to `folder`. `real` gives the real path of a linked package
 * folder that is in `folder` (#1072). */
export function nodeTree(capabilities: Capabilities<FsCapability | RunStorageCapability>, folder: string): NodeTree {
  const repository = path.resolve(folder);
  const resolve = (virtualPath: string): string => diskPath(capabilities, repository, virtualPath);

  const kind = async (full: string): Promise<"file" | "folder" | null | undefined> => {
    if (!capabilities.fs.existsSync(full)) return null;
    const stat = await capabilities.fs.stat(full);
    return stat.isFile() ? "file" : stat.isDirectory() ? "folder" : null;
  };

  /** The names of the subfolders of `sub`. */
  const folders = async (sub: string): Promise<string[]> => {
    const full = sub === "" ? repository : resolve(sub);
    if ((await kind(full)) !== "folder") return [];
    const found: string[] = [];
    for (const name of await capabilities.fs.readdir(full)) {
      if ((await kind(path.join(full, name))) === "folder") found.push(name);
    }
    return found.toSorted();
  };

  /** The path of `sub` from the real folder of the repository, after links. */
  const real = async (sub: string): Promise<string | null | undefined> => {
    const full = resolve(sub);
    if ((await kind(full)) !== "folder") return null;
    const relative = path.relative(await capabilities.fs.realpath(repository), await capabilities.fs.realpath(full));
    const parts = relative.split(path.sep);
    if (path.isAbsolute(relative) || parts[0] === ".." || parts.includes("node_modules")) return null;
    return parts.join("/");
  };

  return {
    diskPath: resolve,
    real,
    read: async (file) => {
      const full = resolve(file);
      return (await kind(full)) === "file" ? capabilities.fs.readFile(full, "utf8") : null;
    },
    list: folders,
  };
}
