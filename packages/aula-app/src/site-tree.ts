// The tree of files that `aula site` wrote beside the page: `tree.json` lists the files, and each
// file is at `tree/<path>`. A static host cannot list a folder, so the list says which files and
// folders there are. The page reads it as its type: `aula site` wrote it.

import { pathsTree, type Tree } from "@beff/aula-bundle";
import type { Video } from "@beff/aula-project";

import type { FilesLike } from "./capabilities.ts";

/** `tree.json`: the name of the playlist folder, the paths of its files (from its root), and the
 * precomputed video list that `aula site` wrote so the page can render the sidebar before esbuild
 * and the engine load. */
interface TreeList {
  name: string;
  files: string[];
  videos?: Video[];
}

const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The files of the tree. `download` gets the bytes at a URL relative to the page; an HTTP error
 * throws. The tree never changes, so each file is downloaded at most once and there are no changes
 * to watch. */
export function siteTree(download: (url: string) => Promise<Uint8Array>): FilesLike {
  const text = new TextDecoder();
  interface Listing {
    name: string;
    files: Set<string>;
    folders: Tree;
    videos: Video[] | null;
  }
  let listing: Promise<Listing> | undefined;
  const list = (): Promise<Listing> => {
    listing ??= download("tree.json").then((bytes) => {
      const parsed: TreeList = JSON.parse(text.decode(bytes));
      return {
        name: parsed.name,
        files: new Set(parsed.files),
        folders: pathsTree(parsed.files, () => Promise.resolve(null)),
        videos: parsed.videos ?? null,
      };
    });
    return listing;
  };
  const cache = new Map<string, Promise<Uint8Array>>();
  const fetchFile = (path: string): Promise<Uint8Array> => {
    let found = cache.get(path);
    if (!found) {
      found = download(`tree/${encode(path)}`);
      cache.set(path, found);
    }
    return found;
  };
  return {
    name: async () => (await list()).name,
    read: async (path) => {
      const { files } = await list();
      return files.has(path) ? text.decode(await fetchFile(path)) : null;
    },
    bytes: async (path) => {
      const { files } = await list();
      return files.has(path) ? fetchFile(path) : null;
    },
    list: async (folder) => (await list()).folders.list(folder),
    videos: async () => (await list()).videos,
    watch: () => undefined,
  };
}
