// The files of a folder that the viewer opened, through the File System Access API, by paths
// from its root. The app reads only the files a build needs; it writes nothing there. Changes
// are found by polling: once a second, the modification time of each file read so far
// (FileSystemObserver is not in every browser yet).

import { fileIn, folderIn, type FilesLike } from "aula-app";

/** How often the files read are checked for changes, in milliseconds. */
const POLL_MS = 1000;

/** The files in `root`. `every(callback, ms)` calls `callback` every `ms` milliseconds. */
export function folderTree(
  root: FileSystemDirectoryHandle,
  every: (callback: () => void, ms: number) => void,
): FilesLike {
  /** Each file read, with its modification time then. */
  const seen = new Map<string, number>();
  const folder = async (parts: readonly string[]): Promise<FileSystemDirectoryHandle | null> => {
    let at: FileSystemDirectoryHandle | null = root;
    for (const part of parts) at = at && (await folderIn(at, part));
    return at;
  };
  /** The file at `path`, or null. */
  const file = async (path: string): Promise<File | null> => {
    const parts = path.split("/").filter(Boolean);
    const name = parts.pop();
    const parent = name === undefined ? null : await folder(parts);
    const handle = parent && name !== undefined ? await fileIn(parent, name) : null;
    return handle ? handle.getFile() : null;
  };
  return {
    name: () => Promise.resolve(root.name),
    read: async (path) => {
      const found = await file(path);
      if (!found) return null;
      seen.set(path, found.lastModified);
      return found.text();
    },
    bytes: async (path) => {
      const found = await file(path);
      return found ? new Uint8Array(await found.arrayBuffer()) : null;
    },
    list: async (path) => {
      const at = await folder(path.split("/").filter(Boolean));
      const names: string[] = [];
      if (!at) return names;
      for await (const [name, handle] of at.entries()) {
        if (handle.kind === "directory") names.push(name);
      }
      return names.toSorted();
    },
    watch: (changed) => {
      let checking = false;
      every(() => {
        if (checking) return;
        checking = true;
        void (async () => {
          let any = false;
          for (const [path, time] of seen) {
            const now = (await file(path))?.lastModified ?? null;
            if (now === time) continue;
            any = true;
            if (now === null) seen.delete(path);
            else seen.set(path, now);
          }
          if (any) changed();
        })().finally(() => {
          checking = false;
        });
      }, POLL_MS);
    },
  };
}
