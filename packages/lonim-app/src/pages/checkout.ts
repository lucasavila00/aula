// The folder the viewer opened, through the File System Access API: its files by paths from
// its root. The page reads only the files a build needs; it writes nothing there.

import type { CheckoutLike } from "./workspace.ts";

/** The checkout in `root`. */
export function directoryCheckout(root: FileSystemDirectoryHandle): CheckoutLike {
  const folder = async (parts: readonly string[]): Promise<FileSystemDirectoryHandle | null> => {
    let at = root;
    for (const part of parts) {
      try {
        at = await at.getDirectoryHandle(part);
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
        return await (await (await parent.getFileHandle(name)).getFile()).text();
      } catch {
        return null;
      }
    },
    list: async (path) => {
      const at = await folder(path.split("/").filter(Boolean));
      const names: string[] = [];
      if (!at) return names;
      for await (const [name, handle] of at.entries()) if (handle.kind === "directory") names.push(name);
      return names.toSorted();
    },
  };
}
