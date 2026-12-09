// The entry file of the page of `aula site` and `aula web` (ADR 04): the app with the files of the
// site root (`bundle.json` and `media/`), and the change events of `aula web` (`changes`).
// aula-voice in the browser is its narrator. Each video has a URL, `<root>/<video>/` (aula-app's
// route.ts).

import { siteFiles, siteRoot, siteRouter, startApp } from "aula-app";

// The site root, before the URL changes: a video page (`<video>/index.html`) has a `<base href>`
// at the root. The downloads resolve against it, because the URL can change to a video's.
const root = siteRoot(document);

const files = siteFiles(
  async (url) => {
    const response = await fetch(new URL(url, root));
    if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
    return new Uint8Array(await response.arrayBuffer());
  },
  // A static host has no `changes`: the stream fails, and the browser does not open it again.
  (url, message) => {
    new EventSource(new URL(url, root)).addEventListener("message", () => message());
  },
);

startApp(
  window,
  { files: () => files },
  // A worker of the pool: the entry chunk `assets/<id>/pool-worker.js`, beside this file's chunk.
  new URL(/* @vite-ignore */ "./pool-worker.js", import.meta.url),
  siteRouter(window, root),
);
