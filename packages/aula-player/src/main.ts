// The entry file of the page of `aula site` and `aula web` (ADR 04): the app with the files of the
// site root (the site bundle, `bundle-<build id>.json`, and `media/`), and the change events of
// `aula web` (`changes`). aula-voice in the browser is its narrator. The page is one app (#1281):
// its router (aula-player's src/pages/router.tsx) gives each view of each video its URL, and a move
// between them does not load the page again, so the engine and the narrator start one time.

import { appRouter, siteRouter } from "./pages/router.tsx";
import { createBrowserHistory } from "aula-player";
import { mountPages } from "./pages/mount.tsx";
import { siteFiles } from "./site-bundle.ts";
import { siteRoot } from "./route.ts";
import { createApp, type Platform } from "./services.ts";

// The site root, before the URL changes: a page of a video (`<video>/index.html`) has a
// `<base href>` at the root. The downloads resolve against it, because the URL can change to a
// video's.
const root = siteRoot(document);

// The site bundle's name carries this build's id — the folder of this entry chunk
// (`assets/<id>/index.js`, vite.ts) — so a new entry script never reads a bundle of another build
// by a fixed name (#1314, as #504 for the scripts). `aula site` writes the bundle at this name,
// and `aula web` serves it there.
const buildId = new URL(import.meta.url).pathname.split("/").at(-2);
if (buildId == null || buildId === "") {
  throw new Error("the page's entry chunk has no build folder: the site bundle cannot be named");
}

const files = siteFiles(
  async (url) => {
    const response = await fetch(new URL(url, root));
    if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
    return new Uint8Array(await response.arrayBuffer());
  },
  // A static host has no `changes`: the stream fails, and the browser does not open it again.
  (url, message) => {
    new EventSource(new URL(url, root)).addEventListener("message", () => void message());
  },
  `bundle-${buildId}.json`,
);

// The app reads no URL: it makes the bag of capabilities of the page. The router of the site is
// made from the bag, and the app starts on it. The router reads the URL of the page; each view
// reads the loaded video (#1283). It keeps a restored scroll in full on this window
// (`keepRestoredScroll` of aula-player's router.tsx).
const app = createApp(
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the window is the platform; its audio constructors take no null, the platform's callers pass null for absent options, which the constructors read as absent
  window as Platform,
  { files: () => files },
  // A worker of the pool: the entry chunk `assets/<id>/pool-worker.js`, beside this file's chunk.
  new URL(/* @vite-ignore */ "./pool-worker.js", import.meta.url),
);
const router = siteRouter(app.capabilities, root, createBrowserHistory(), window);
app.start(appRouter(router));
mountPages(app.capabilities, document, router);
