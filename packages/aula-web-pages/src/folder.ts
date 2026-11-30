// The Pages build's files module: until the viewer opens a folder, the examples that ship with
// the build (examples.ts); then a workspace folder on the viewer's computer, opened with the File
// System Access API. Its control is the large "Open your own folder" button; the page remembers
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

/** The files of the folder the viewer opens; `examples` before that. `narration` is the URL of
 * the examples' narrated chapters. */
export function folderFiles(access: FolderAccess, examples: FilesLike, narration: string): FilesModule {
  let files: FilesLike | null = null;
  return {
    narration,
    files: () => files ?? examples,
    mount: (box, changed, fail) => {
      const document = box.ownerDocument;
      const about = document.createElement("p");
      about.className = "mx-1 my-2 text-sm text-[#6e6e73]";
      about.textContent =
        "These examples play in this browser. Open your own aula workspace to build and play its videos here. Opening a folder needs Chrome or Edge.";
      const button = document.createElement("button");
      button.className =
        "open w-full rounded-xl bg-[#0b57d0] px-4 py-3 text-base font-semibold text-white hover:bg-[#0842a0]";
      button.textContent = "Open your own folder";
      box.append(button, about);
      const open = async (folder: FileSystemDirectoryHandle): Promise<void> => {
        files = folderTree(folder, (callback, ms) => {
          access.every(callback, ms);
        });
        button.textContent = `Open another folder (now ${folder.name})`;
        about.textContent = `The videos of ${folder.name}, built in this browser.`;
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
