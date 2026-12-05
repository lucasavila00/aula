// The files of a project zip (`aula bundle`), in memory: the page reads the zip once
// (@beff/aula-bundle's `zipTree`). `bundle()` returns null so the build worker lazy-loads
// `esbuild-wasm` and bundles the zip into the same `WorkspaceBundle` format used by `aula site`
// and `aula web`. The files never change, and the page writes nothing.

import { zipTree } from "@beff/aula-bundle/zip";

import type { FilesLike } from "./capabilities.ts";

/** The name of a project zip from its file name: without `.zip`. */
export const zipName = (file: string): string => file.replace(/\.zip$/i, "");

/** The files of the zip `bytes`, named `name`, by paths from its root. A path that leaves the
 * root throws. */
export function zipFiles(bytes: Uint8Array, name: string): FilesLike {
  const tree = zipTree(bytes);
  return {
    bundle: () => Promise.resolve(null),
    source: {
      name: () => Promise.resolve(name),
      read: (path) => tree.read(path),
      list: (folder) => tree.list(folder),
    },
    bytes: (path) => Promise.resolve(tree.bytes(path)),
    watch: () => undefined,
  };
}
