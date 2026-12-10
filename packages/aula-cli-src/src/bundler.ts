// The Node-side bundler capability (`Bundler`) and workspace tree (`nodeTree`) shared by
// `aula site`, `aula web` and `aula check` (series roots).
//
// `createNodeBundler` lazily loads `esbuild-wasm` on the first build and keeps it alive until
// `stop()` is called (`await using` calls it at the end of the scope, also after an error).
// `nodeTree` reads workspace files relative to `folder` (so source maps stay
// workspace-relative and never leak local disk paths); its `diskPath` is the `diskPath` of
// @beff/aula-project/node, the one `aula export` uses, so a package in `node_modules` is the
// copy the host really loaded in every command.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { Bundler, Tree } from "@beff/aula-bundle";
import { diskPath } from "@beff/aula-project/node";
import type { FsCapability } from "./capabilities.ts";

/** A Node-side `Bundler` that starts lazily on the first `build` and can be stopped cleanly.
 * `[Symbol.asyncDispose]` is `stop`. */
export interface NodeBundler extends Bundler, AsyncDisposable {
  stop(): Promise<void>;
}

/** What the bundler uses of `esbuild-wasm`. */
type Esbuild = Pick<typeof import("esbuild-wasm"), "build" | "stop">;

/** Creates a lazy Node `Bundler` backed by `esbuild-wasm` (`load` imports it; a test passes a
 * fake). */
export function createNodeBundler(load: () => Promise<Esbuild> = () => import("esbuild-wasm")): NodeBundler {
  let loaded: Promise<Esbuild> | null = null;
  const stop = async (): Promise<void> => {
    if (loaded === null) return;
    const esbuild = await loaded;
    loaded = null;
    await esbuild.stop();
  };
  return {
    build: async (options) => {
      loaded ??= load();
      const esbuild = await loaded;
      return esbuild.build(options);
    },
    stop,
    [Symbol.asyncDispose]: stop,
  };
}

/** A `Tree` backed by `folder` on disk, plus `diskPath` to map workspace-relative paths (the
 * `diskPath` of @beff/aula-project/node) to their absolute paths. */
export interface NodeTree extends Tree {
  diskPath(virtualPath: string): string;
}

/** Reads workspace files relative to `folder`. */
export function nodeTree(capabilities: Capabilities<FsCapability>, folder: string): NodeTree {
  const root = path.resolve(folder);
  const resolve = (virtualPath: string): string => diskPath(capabilities, root, virtualPath);

  const kind = async (full: string): Promise<"file" | "folder" | null> => {
    if (!capabilities.fs.existsSync(full)) return null;
    const stat = await capabilities.fs.stat(full);
    return stat.isFile() ? "file" : stat.isDirectory() ? "folder" : null;
  };

  /** The names of the subfolders or of the files of `sub`. */
  const names = async (sub: string, of: "file" | "folder"): Promise<string[]> => {
    const full = sub === "" ? root : resolve(sub);
    if ((await kind(full)) !== "folder") return [];
    const found: string[] = [];
    for (const name of await capabilities.fs.readdir(full)) {
      if ((await kind(path.join(full, name))) === of) found.push(name);
    }
    return found.toSorted();
  };

  return {
    diskPath: resolve,
    read: async (file) => {
      const full = resolve(file);
      return (await kind(full)) === "file" ? capabilities.fs.readFile(full, "utf8") : null;
    },
    list: (sub) => names(sub, "folder"),
    files: (sub) => names(sub, "file"),
  };
}
