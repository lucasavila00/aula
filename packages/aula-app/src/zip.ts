// The files of a project zip (`aula bundle`), in memory: the page reads the zip once (fflate) and
// gives it to the same build as an opened folder. The files never change, and the page writes
// nothing.

import { unzipSync } from "fflate";

import type { FilesLike } from "./capabilities.ts";

/** The name of a project zip from its file name: without `.zip`. */
export const zipName = (file: string): string => file.replace(/\.zip$/i, "");

/** The files of the zip `bytes`, named `name`, by paths from its root. A path that leaves the
 * root throws. */
export function zipFiles(bytes: Uint8Array, name: string): FilesLike {
  const files = new Map<string, Uint8Array>();
  for (const [path, data] of Object.entries(unzipSync(bytes))) {
    if (path.endsWith("/")) continue;
    if (path.startsWith("/") || path.includes("\\") || path.split("/").includes("..")) {
      throw new Error(`the zip has the path ${path}, which is outside its root`);
    }
    files.set(path, data);
  }
  const text = new TextDecoder();
  return {
    name: () => Promise.resolve(name),
    read: (path) => {
      const data = files.get(path);
      return Promise.resolve(data === undefined ? null : text.decode(data));
    },
    list: (folder) => {
      const prefix = folder === "" ? "" : `${folder}/`;
      const names = new Set<string>();
      for (const path of files.keys()) {
        if (!path.startsWith(prefix)) continue;
        const [first, ...rest] = path.slice(prefix.length).split("/");
        if (first !== undefined && rest.length > 0) names.add(first);
      }
      return Promise.resolve([...names].toSorted());
    },
    watch: () => undefined,
  };
}
