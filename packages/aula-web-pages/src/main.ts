// The entry file of the page of `aula site` and `aula web` (ADR 04): the app with the files of the
// site root (`bundle.json`, `media/` and the data of each article), and the change events of
// `aula web` (`changes`). aula-voice in the browser is its narrator. The page is one app (#1281):
// its router (aula-app's src/pages/router.ts) gives each view of each video its URL, and a move
// between them does not load the page again, so the engine and the narrator start one time.

import { appRouter, mountPages, siteFiles, siteRoot, siteRouter, startApp } from "aula-app";

// The site root, before the URL changes: a page of a video (`<video>/index.html`) has a
// `<base href>` at the root. The downloads resolve against it, because the URL can change to a
// video's.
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

// The router reads the URL of the page; the article route reads `<video>/article.json`.
const router = siteRouter(root, { article: (video) => files.article(video) });

const shell = startApp(
  window,
  { files: () => files },
  // A worker of the pool: the entry chunk `assets/<id>/pool-worker.js`, beside this file's chunk.
  new URL(/* @vite-ignore */ "./pool-worker.js", import.meta.url),
  appRouter(router),
);
mountPages(document, shell, router);
