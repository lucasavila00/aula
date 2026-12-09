// The Node-side bundler capability (`Bundler`) and workspace tree (`nodeTree`) shared by
// `aula site`, `aula web` and `aula check` (series roots).
//
// `createNodeBundler` lazily loads `esbuild-wasm` on the first build and keeps it alive until
// `stop()` is called (`await using` calls it at the end of the scope, also after an error). `nodeTree` reads workspace files relative to `folder` (so source maps stay
// workspace-relative and never leak local disk paths) and resolves root-level `node_modules/<pkg>`
// up through ancestor directories using Node's nearest-directory package lookup. A package that
// is a link to a folder in `folder` has the real path of that folder (`real`, #1072).

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { Bundler, Tree } from "@beff/aula-bundle";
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

const ROOT_NODE_MODULE = /^node_modules\/((?:@[^/]+\/)?[^/]+)(?:\/(.*))?$/;

/** A `Tree` backed by `folder` on disk, plus `diskPath` to map workspace-relative paths (including
 * ancestor `node_modules/<pkg>` entries) to their absolute paths for file watching. */
export interface NodeTree extends Tree {
  diskPath(virtualPath: string): string | null;
}

/** Reads workspace files relative to `folder`. Root-level `node_modules/<pkg>/...` paths walk up
 * from `folder` to the filesystem root, stopping at the first directory containing that package.
 * `real` gives the real path of a linked package folder that is in `folder` (#1072). */
export function nodeTree(capabilities: Capabilities<FsCapability>, folder: string): NodeTree {
  const root = path.resolve(folder);
  const diskPath = (virtualPath: string): string | null => {
    const match = ROOT_NODE_MODULE.exec(virtualPath);
    if (match !== null) {
      const pkg = match[1];
      if (pkg === undefined) return null;
      for (let dir = root; ;) {
        if (capabilities.fs.existsSync(path.join(dir, "node_modules", pkg))) {
          return path.join(dir, virtualPath);
        }
        const parent = path.dirname(dir);
        if (parent === dir) return null;
        dir = parent;
      }
    }
    return path.join(root, virtualPath);
  };

  const kind = async (full: string | null): Promise<"file" | "folder" | null> => {
    if (full === null || !capabilities.fs.existsSync(full)) return null;
    const stat = await capabilities.fs.stat(full);
    return stat.isFile() ? "file" : stat.isDirectory() ? "folder" : null;
  };

  /** The names of the subfolders or of the files of `sub`. */
  const names = async (sub: string, of: "file" | "folder"): Promise<string[]> => {
    const full = sub === "" ? root : diskPath(sub);
    if ((await kind(full)) !== "folder" || full === null) return [];
    const found: string[] = [];
    for (const name of await capabilities.fs.readdir(full)) {
      if ((await kind(path.join(full, name))) === of) found.push(name);
    }
    return found.toSorted();
  };

  /** The real folder of the root, after links: `real` names the real folders from it. */
  let realRoot: Promise<string> | undefined;
  const real = async (sub: string): Promise<string | null> => {
    const full = diskPath(sub);
    if ((await kind(full)) !== "folder" || full === null) return null;
    const relative = path.relative(
      await (realRoot ??= capabilities.fs.realpath(root)),
      await capabilities.fs.realpath(full),
    );
    const parts = relative.split(path.sep);
    if (path.isAbsolute(relative) || parts[0] === ".." || parts.includes("node_modules")) return null;
    return parts.join("/");
  };

  return {
    diskPath,
    real,
    read: async (file) => {
      const full = diskPath(file);
      return (await kind(full)) === "file" && full !== null ? capabilities.fs.readFile(full, "utf8") : null;
    },
    list: (sub) => names(sub, "folder"),
    files: (sub) => names(sub, "file"),
  };
}
