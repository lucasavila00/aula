// The entry file of the GitHub Pages build: the app with the files of a folder the viewer
// opens (File System Access, remembered in IndexedDB), and Kokoro on WebGPU as the default
// narrator.

import { startApp } from "lonim-app";

import { folderFiles } from "./folder.ts";

/** The folder opened last, in IndexedDB. */
const folders = (): Promise<IDBObjectStore> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open("lonim-pages", 1);
    request.addEventListener("upgradeneeded", () => request.result.createObjectStore("folders"));
    request.addEventListener("success", () => {
      resolve(request.result.transaction("folders", "readwrite").objectStore("folders"));
    });
    request.addEventListener("error", () => {
      reject(request.error ?? new Error("IndexedDB failed"));
    });
  });

startApp(
  window,
  { narrator: { kind: "webgpu" } },
  folderFiles({
    pick: () => ("showDirectoryPicker" in window ? window.showDirectoryPicker({ mode: "read" }) : null),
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
