// The entry file of the GitHub Pages build: the app with the files of a folder the viewer
// opens (File System Access, remembered in IndexedDB), and Kokoro on WebGPU as the default
// narrator.

import { startApp } from "aula-app";

import { folderFiles } from "./folder.ts";

/** The folder opened last, in IndexedDB. */
const folders = (): Promise<IDBObjectStore> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open("aula-pages", 1);
    request.addEventListener("upgradeneeded", () => request.result.createObjectStore("folders"));
    request.addEventListener("success", () => {
      resolve(request.result.transaction("folders", "readwrite").objectStore("folders"));
    });
    request.addEventListener("error", () => {
      reject(request.error ?? new Error("IndexedDB failed"));
    });
  });

/** The folder that the viewer picks, or null when the viewer closes the picker. */
async function pick(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await window.showDirectoryPicker({ mode: "read" });
    // oxlint-disable-next-line aula/no-catch -- a platform adapter: showDirectoryPicker reports a closed picker only by a rejection
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  }
}

startApp(
  window,
  { narrator: { kind: "webgpu" } },
  folderFiles({
    pick: () => ("showDirectoryPicker" in window ? pick() : null),
    recall: async () => {
      const request = (await folders()).get("last");
      return new Promise((resolve) => {
        request.addEventListener("success", () => {
          resolve(request.result instanceof FileSystemDirectoryHandle ? request.result : null);
        });
        request.addEventListener("error", () => {
          resolve(null);
        });
      });
    },
    remember: async (folder) => {
      (await folders()).put(folder, "last");
    },
    every: (callback, ms) => {
      setInterval(callback, ms);
    },
    permitted: async (folder, ask) =>
      (await (ask ? folder.requestPermission({ mode: "read" }) : folder.queryPermission({ mode: "read" }))) ===
      "granted",
  }),
);
