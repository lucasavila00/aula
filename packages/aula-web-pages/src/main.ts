// The entry file of the site build (`aula site`): the app with the prebuilt bundle beside the page
// (`bundle.json` and `media/`) and optional `?src=<url>` project zips; aula-voice in the browser
// is its narrator. The page narrates every project in the browser. Each video has a URL,
// `<root>/<video>/` (aula-app's route.ts).

import { siteRoot, siteRouter, startApp } from "aula-app";

import { pageFiles } from "./files.ts";

// The site root, before the URL changes: a video page (`<video>/index.html`) has a `<base href>`
// at the root. The downloads resolve against it, because the URL can change to a video's.
const root = siteRoot(document);

startApp(
  window,
  pageFiles({
    download: async (url) => {
      const response = await fetch(new URL(url, root));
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
  siteRouter(window, root),
);
