// The entry file of the GitHub Pages build: the app with the videos of this repository (project
// zips that ship with the build, in videos/), a zip at a link (`?src=<url>`), the files of a
// folder the viewer opens (File System Access), and Kokoro on WebGPU as the narrator. The page
// narrates every project in the browser. `?narrator=tiny-voca-f2` or `?narrator=tiny-voca-m2`
// narrates with tiny-voca on WebAssembly instead, until the web app has its narrator setting.

import { type Narrator, startApp } from "aula-app";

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

/** The narrators that `?narrator=` can choose. */
const NARRATORS: readonly Narrator[] = ["webgpu", "tiny-voca-f2", "tiny-voca-m2"];
const asked = new URLSearchParams(location.search).get("narrator");

startApp(
  window,
  NARRATORS.find((narrator) => narrator === asked) ?? "webgpu",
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
);
