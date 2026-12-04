// The tree of files that `aula site` wrote beside the page: `tree.json` lists the files, and each
// file is at `tree/<path>`. A static host cannot list a folder, so the list says which files and
// folders there are. The page reads it as its type: `aula site` wrote it.

import { pathsTree, type Tree } from "@beff/aula-bundle";

import type { FilesLike } from "./capabilities.ts";

/** `tree.json`: the name of the playlist folder, and the paths of its files (from its root). */
interface TreeList {
  name: string;
  files: string[];
}

const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The files of the tree. `download` gets the bytes at a URL relative to the page; an HTTP error
 * throws. The tree never changes, so it has no changes to watch. */
export function siteTree(download: (url: string) => Promise<Uint8Array>): FilesLike {
  const text = new TextDecoder();
  interface Listing {
    name: string;
    files: Set<string>;
    folders: Tree;
  }
  let listing: Promise<Listing> | undefined;
  const list = (): Promise<Listing> => {
    listing ??= download("tree.json").then((bytes) => {
      const parsed: TreeList = JSON.parse(text.decode(bytes));
      return {
        name: parsed.name,
        files: new Set(parsed.files),
        folders: pathsTree(parsed.files, () => Promise.resolve(null)),
      };
    });
    return listing;
  };
  return {
    name: async () => (await list()).name,
    read: async (path) => {
      const { files } = await list();
      return files.has(path) ? text.decode(await download(`tree/${encode(path)}`)) : null;
    },
    bytes: async (path) => {
      const { files } = await list();
      return files.has(path) ? download(`tree/${encode(path)}`) : null;
    },
    list: async (folder) => (await list()).folders.list(folder),
    watch: () => undefined,
  };
}
