// The Node-side bundler capability (`Bundler`) and workspace tree (`nodeTree`) shared by
// `aula site`, `aula web` and `aula check` (series roots).
//
// `createNodeBundler` lazily loads `esbuild-wasm` on the first build and keeps it alive until
// `stop()` is called (`await using` calls it at the end of the scope, also after an error).
// `nodeTree` reads workspace files relative to `folder` (so source maps stay
// workspace-relative and never leak local disk paths); its `diskPath` is the `diskPath` of
// @beff/aula-video/node, the one `aula export` uses, so a package in `node_modules` is the
// copy the host really loaded in every command. A package that is a link to a folder in
// `folder` has the real path of that folder (`real`, #1072).

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { Bundler, Tree } from "@beff/aula-bundle";
import { diskPath } from "@beff/aula-video/node";
import type { FsCapability } from "@beff/aula-video/node";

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
  let loaded: Promise<Esbuild> | null | undefined = null;
  const stop = async (): Promise<void> => {
    if (loaded == null) return;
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
 * `diskPath` of @beff/aula-video/node) to their absolute paths. */
export interface NodeTree extends Tree {
  diskPath(virtualPath: string): string;
}

/** Reads workspace files relative to `folder`. `real` gives the real path of a linked package
 * folder that is in `folder` (#1072). */
export function nodeTree(capabilities: Capabilities<FsCapability>, folder: string): NodeTree {
  const root = path.resolve(folder);
  const resolve = (virtualPath: string): string => diskPath(capabilities, root, virtualPath);

  const kind = async (full: string): Promise<"file" | "folder" | null | undefined> => {
    if (!capabilities.fs.existsSync(full)) return null;
    const stat = await capabilities.fs.stat(full);
    return stat.isFile() ? "file" : stat.isDirectory() ? "folder" : null;
  };

  /** The names of the subfolders of `sub`. */
  const folders = async (sub: string): Promise<string[]> => {
    const full = sub === "" ? root : resolve(sub);
    if ((await kind(full)) !== "folder") return [];
    const found: string[] = [];
    for (const name of await capabilities.fs.readdir(full)) {
      if ((await kind(path.join(full, name))) === "folder") found.push(name);
    }
    return found.toSorted();
  };

  /** The real folder of the root, after links: `real` names the real folders from it. */
  let realRoot: Promise<string> | undefined | null;
  const real = async (sub: string): Promise<string | null | undefined> => {
    const full = resolve(sub);
    if ((await kind(full)) !== "folder") return null;
    const relative = path.relative(
      await (realRoot ??= capabilities.fs.realpath(root)),
      await capabilities.fs.realpath(full),
    );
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
