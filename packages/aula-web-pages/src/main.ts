// The entry file of the site build (`aula site`): the app with the prebuilt bundle beside the page
// (`bundle.json` and `media/`) and optional `?src=<url>` project zips; aula-voice in the browser
// is its narrator. The page narrates every project in the browser.

import { startApp } from "aula-app";

import { pageFiles } from "./files.ts";

startApp(
  window,
  pageFiles({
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
