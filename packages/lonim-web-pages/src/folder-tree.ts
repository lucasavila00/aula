// The files of a folder that the viewer opened, through the File System Access API, by paths
// from its root. The app reads only the files a build needs; it writes nothing there. Changes
// are found by polling: once a second, the modification time of each file read so far
// (FileSystemObserver is not in every browser yet).

import type { FilesLike } from "lonim-app";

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
    let at = root;
    for (const part of parts) {
      try {
        at = await at.getDirectoryHandle(part);
        // oxlint-disable-next-line lonim/no-catch -- a missing folder is null
      } catch {
        return null;
      }
    }
    return at;
  };
  return {
    read: async (path) => {
      const parts = path.split("/").filter(Boolean);
      const name = parts.pop();
      const parent = name === undefined ? null : await folder(parts);
      if (!parent || name === undefined) return null;
      try {
        const file = await (await parent.getFileHandle(name)).getFile();
        seen.set(path, file.lastModified);
        return await file.text();
        // oxlint-disable-next-line lonim/no-catch -- a missing file is null
      } catch {
        return null;
      }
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
          const paths: string[] = [];
          for (const [path, time] of seen) {
            const parts = path.split("/");
            const name = parts.pop() ?? "";
            const now = await folder(parts)
              .then(async (parent) =>
                parent ? (await (await parent.getFileHandle(name)).getFile()).lastModified : null,
              )
              // oxlint-disable-next-line lonim/no-catch -- a file that went away is null, a change
              .catch(() => null);
            if (now === time) continue;
            paths.push(path);
            if (now === null) seen.delete(path);
            else seen.set(path, now);
          }
          if (paths.length) changed(paths);
        })().finally(() => {
          checking = false;
        });
      }, POLL_MS);
    },
  };
}
