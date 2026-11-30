// The "Open a lonim folder" button of the Pages build: the viewer picks a workspace on their
// computer; the page remembers it (a reload then asks only for permission) and lists its
// videos.

import type { Page } from "../view.ts";

/** The browser's folder access, from the entry file. */
export interface FolderAccess {
  /** Asks the viewer for a folder; null when the browser has no File System Access API. */
  pick(): Promise<FileSystemDirectoryHandle> | null;
  /** The folder opened last, or null. */
  recall(): Promise<FileSystemDirectoryHandle | null>;
  remember(folder: FileSystemDirectoryHandle): Promise<void>;
  /** True when the page may read `folder`; `ask` asks the viewer (inside a click). */
  permitted(folder: FileSystemDirectoryHandle, ask: boolean): Promise<boolean>;
}

/** Wires `button`; `use` opens a folder (and lists its videos). */
export function wireOpener(
  button: HTMLButtonElement,
  page: Page,
  access: FolderAccess,
  use: (folder: FileSystemDirectoryHandle) => Promise<void>,
): void {
  let opened = false;
  const open = async (folder: FileSystemDirectoryHandle): Promise<void> => {
    opened = true;
    button.textContent = `Open another folder (now ${folder.name})`;
    await access.remember(folder).catch(() => undefined);
    await use(folder);
  };
  button.addEventListener("click", () => {
    void (async () => {
      const last = opened ? null : await access.recall().catch(() => null);
      if (last && (await access.permitted(last, true))) {
        await open(last);
        return;
      }
      const picking = access.pick();
      if (!picking) {
        page.fail("This browser cannot open folders (the File System Access API): use Chrome or Edge.");
        return;
      }
      await open(await picking);
    })().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      page.fail(`The folder could not open: ${error instanceof Error ? error.message : String(error)}`);
    });
  });
  void access
    .recall()
    .then(async (last) => {
      if (!last) return;
      if (await access.permitted(last, false)) await open(last);
      else button.textContent = `Open ${last.name} again`;
    })
    .catch(() => undefined);
}
