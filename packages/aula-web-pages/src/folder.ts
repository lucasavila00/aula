// The Pages build's files module: a workspace folder on the viewer's computer, opened with the
// File System Access API. Its control is the "Open a aula folder" button; the page remembers
// the folder, so a reload asks only for permission.

import type { FilesLike, FilesModule } from "aula-app";
import { folderTree } from "./folder-tree.ts";

/** The browser's folder access, from the entry file. */
export interface FolderAccess {
  /** Asks the viewer for a folder: the folder, or null when the viewer closed the picker; null
   * (no promise) when the browser has no File System Access API. */
  pick(): Promise<FileSystemDirectoryHandle | null> | null;
  /** The folder opened last, or null. */
  recall(): Promise<FileSystemDirectoryHandle | null>;
  remember(folder: FileSystemDirectoryHandle): Promise<void>;
  /** True when the page may read `folder`; `ask` asks the viewer (inside a click). */
  permitted(folder: FileSystemDirectoryHandle, ask: boolean): Promise<boolean>;
  /** Calls `callback` every `ms` milliseconds (`setInterval`). */
  every(callback: () => void, ms: number): void;
}

/** The files of the folder the viewer opens. */
export function folderFiles(access: FolderAccess): FilesModule {
  let files: FilesLike | null = null;
  return {
    files: () => files,
    mount: (box, changed, fail) => {
      const document = box.ownerDocument;
      const about = document.createElement("p");
      about.className = "mx-3 my-1 text-sm text-[#6e6e73]";
      about.textContent =
        "Builds and plays the videos of a aula workspace on your computer, in this browser. Opening a folder needs Chrome or Edge.";
      const button = document.createElement("button");
      button.className = "open text-[#0b57d0]";
      button.textContent = "Open a aula folder";
      box.append(about, button);
      const open = async (folder: FileSystemDirectoryHandle): Promise<void> => {
        files = folderTree(folder, (callback, ms) => {
          access.every(callback, ms);
        });
        button.textContent = `Open another folder (now ${folder.name})`;
        await access.remember(folder);
        changed();
      };
      // An error goes up to the page's error listener, which shows it.
      const choose = async (): Promise<void> => {
        const last = files ? null : await access.recall();
        if (last && (await access.permitted(last, true))) {
          await open(last);
          return;
        }
        const picking = access.pick();
        if (!picking) {
          fail("This browser cannot open folders (the File System Access API): use Chrome or Edge.");
          return;
        }
        const folder = await picking;
        if (folder) await open(folder);
      };
      const reopen = async (): Promise<void> => {
        const last = await access.recall();
        if (!last) return;
        if (await access.permitted(last, false)) await open(last);
        else button.textContent = `Open ${last.name} again`;
      };
      button.addEventListener("click", () => {
        void choose();
      });
      void reopen();
    },
  };
}
