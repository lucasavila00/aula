// The Pages build's files module. The page opens three kinds of input, and the app builds each
// in the same way, from a tree of files:
// - A video of this repository: a project zip that ships with the build (videos.ts). The module's
//   shelf gives them to the app, which lists them with the folder's projects, each one time.
// - A zip at a link, `?src=<url>`: the page shows the host and opens the zip after one click,
//   because the zip's code runs in this page.
// - A workspace folder on the viewer's computer, opened with the File System Access API. Its
//   control is "Open a folder", in "Your own video"; the page remembers the folder, so a reload
//   asks only for permission.
// A zip that the viewer drops or opens is the app's own control (aula-app).

import type { FilesLike, FilesModule } from "aula-app";
import { type VideoList, VIDEO_LIST, videoZip } from "./videos.ts";
import { folderTree } from "./folder-tree.ts";

/** The browser's folder access and downloads, from the entry file. */
export interface PageAccess {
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
  /** The bytes at `url` (relative to the page); an HTTP error throws. */
  download(url: string): Promise<Uint8Array>;
  /** The `src` parameter of the page's URL, resolved against the page, or null. */
  src: URL | null;
}

const BIG_BUTTON = "w-full rounded-xl bg-[#0b57d0] px-4 py-3 text-base font-semibold text-white hover:bg-[#0842a0]";

/** The files of the folder the viewer opens, and the videos of this repository; the videos and
 * the zip of `?src=` open through the app's `open`. */
export function pageFiles(access: PageAccess): FilesModule {
  let files: FilesLike | null = null;
  return {
    files: () => files,
    shelf: {
      videos: async () => {
        const list: VideoList = JSON.parse(new TextDecoder().decode(await access.download(VIDEO_LIST)));
        return list.videos;
      },
      zip: (slug) => access.download(videoZip(slug)),
    },
    mount: ({ notice, own, note }, controls) => {
      const document = own.ownerDocument;
      const element = <K extends keyof HTMLElementTagNameMap>(
        tag: K,
        className: string,
        text: string,
      ): HTMLElementTagNameMap[K] => {
        const made = document.createElement(tag);
        made.className = className;
        made.textContent = text;
        return made;
      };

      const src = access.src;
      if (src) {
        const question = element(
          "p",
          "mx-1 my-2 text-sm",
          `This link opens a video from ${src.host}. Its code runs in this page. Open it only if you trust ${src.host}.`,
        );
        const confirm = element("button", `mb-3 ${BIG_BUTTON}`, `Open the video from ${src.host}`);
        confirm.addEventListener("click", () => {
          question.remove();
          confirm.remove();
          // An error goes up to the page's error listener, which shows it.
          void access.download(src.href).then((bytes) => controls.open(bytes));
        });
        notice.append(question, confirm);
      }

      const button = element("button", "open-folder text-[#0b57d0]", "Open a folder");
      own.append(button);
      note.prepend("A folder needs Chrome or Edge. ");
      const open = async (folder: FileSystemDirectoryHandle): Promise<void> => {
        files = folderTree(folder, (callback, ms) => {
          access.every(callback, ms);
        });
        button.textContent = `Open another folder (now ${folder.name})`;
        await access.remember(folder);
        controls.changed();
      };
      const choose = async (): Promise<void> => {
        const last = files ? null : await access.recall();
        if (last && (await access.permitted(last, true))) {
          await open(last);
          return;
        }
        const picking = access.pick();
        if (!picking) {
          controls.fail("This browser cannot open folders (the File System Access API): use Chrome or Edge.");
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
      // A link's zip waits for its click: the remembered folder does not open in its place.
      if (!src) void reopen();
    },
  };
}
