// The entry file of the GitHub Pages build: the app with the videos of this repository (project
// zips that ship with the build, in videos/), a zip at a link (`?src=<url>`), the files of a
// folder the viewer opens (File System Access); aula-voice in the browser is its narrator. The page
// narrates every project in the browser.

import { startApp } from "aula-app";

import { pageFiles } from "./files.ts";

/** The folder that the viewer picks, or null when the viewer closes the picker. */
async function pick(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await window.showDirectoryPicker({ mode: "read" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  }
}

startApp(
  window,
  pageFiles({
    pick: () => ("showDirectoryPicker" in window ? pick() : null),
    every: (callback, ms) => {
      setInterval(callback, ms);
    },
    download: async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    src: (() => {
      const src = new URLSearchParams(location.search).get("src");
      return src === null ? null : new URL(src, location.href);
    })(),
  }),
  // The build worker: the entry chunk `assets/<id>/build-worker.js`, beside this file's chunk.
  new URL(/* @vite-ignore */ "./build-worker.js", import.meta.url),
);
