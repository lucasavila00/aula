// The entry file of the player full, the page of `aula build` and `aula dev` (ADR 04): the app with the files of the
// site root (the site list that the page's data names, and the bundle of each video), and the change events of
// `aula dev` (`changes`). aula-voice in the browser is its narrator. The page is one app (#1281):
// its router (aula-player's src/pages/router.tsx) gives each view of each video its URL, and a move
// between them does not load the page again, so the engine and the narrator start one time.

import { PAGE_DATA_ID, settled } from "aula-engine";
import { FileError } from "aula-ui/crash";

import { appRouter, siteRouter } from "./pages/router.tsx";
import { createBrowserHistory } from "@beff/aula-player";
import { mountPages } from "./pages/mount.tsx";
import { pageHost } from "./host-data.ts";
import { pageData, pageDataOf } from "./page-data.ts";
import { frameHost } from "./frame-host.ts";
import type { PlayerEventHandler } from "./player-events.ts";
import { siteFiles } from "./site-bundle.ts";
import { siteRoot } from "./route.ts";
import { createApp, type Platform } from "./services.ts";
import { siteStore } from "./settings.ts";
import { loadNewVersion, startMoment } from "./site-version.ts";

// The site root, before the URL changes: a page of a video (`<video>/index.html`) has a
// `<base href>` at the root. The downloads resolve against it, because the URL can change to a
// video's.
const root = siteRoot(document);

/** The file of the site at `url`: a file that does not load is a `FileError`. */
const download = async (url: URL): Promise<Response> => {
  const response = await settled(fetch(url));
  if (response._tag === "Left") throw new FileError(url.href, response.left);
  if (!response.right.ok) throw new FileError(url.href, new Error(`HTTP ${String(response.right.status)}`));
  return response.right;
};
const data = pageData(document);
/** The host data of a site on aula-cloud, read one time now (src/host-data.ts). */
const host = pageHost(
  async (url) => (await download(url)).text(),
  data.host.kind === "cloud" ? data.host.data : null,
  root,
);

const files = siteFiles(
  async (url) => new Uint8Array(await (await download(new URL(url, root))).arrayBuffer()),
  // Only `aula dev` has `changes`. After a change the site list has a new name: the root page, which
  // has a fixed name, gives it.
  (url, changed) => {
    if (data.host.kind !== "dev") return;
    new EventSource(new URL(url, root)).addEventListener(
      "message",
      () => void changed(async () => pageDataOf(document, await (await download(root)).text(), root).list),
    );
  },
  // The name of the site list, from the page's data.
  data.list,
  // The version of aula of this page (vite.ts): it plays a video bundle of this version only.
  typeof import.meta.env.AULA_VERSION === "string" ? import.meta.env.AULA_VERSION : "",
  root,
  host,
);

/** The handler of the events of the player, for the host of the site (ADR 43). */
const handlerOf = async (): Promise<PlayerEventHandler | null | undefined> => {
  const { kind } = data.host;
  if (kind === "static")
    return ({ moment }) => loadNewVersion(window, { root: root.href, pageDataId: PAGE_DATA_ID }, moment);
  const app = kind === "cloud" ? (await host)?.app : null;
  return app == null ? null : frameHost(window.parent, app);
};

// The app reads no URL: it makes the bag of capabilities of the page, and the props of its React
// part (`shell`). The router of the site is made from them, and the app starts on it. The router reads the URL of the page; each view
// reads the loaded video (#1283). It keeps a restored scroll in full on this window
// (`keepRestoredScroll` of aula-player's router.tsx).
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the window is the platform; its audio constructors take no null, the platform's callers pass null for absent options, which the constructors read as absent
const platform = window as unknown as Platform;
const app = await createApp(platform, {
  page: "full",
  files: { files: () => files },
  // A worker of the pool: the entry chunk `assets/<id>/pool-worker.js`, beside this file's chunk.
  worker: new URL(/* @vite-ignore */ "./pool-worker.js", import.meta.url),
  startWorker: (url, name) => new Worker(url, { type: "module", name }),
  // The settings of this site only (#1528): every site of the origin has its own keys. The base
  // URL is the site root's now, before the URL changes.
  settings: siteStore(localStorage, root.href),
  // undefined when the page is not a secure context.
  caches: window.isSecureContext ? caches : null,
  // The weight file of the default voice of the language, from the request of the page's head
  // (`voiceScript` of early.ts). Only this page has the code that reads it: a dynamic import,
  // which the player lite never loads.
  weights: async (capabilities, file) => {
    const { readWeights } = await import("./narrator/weights.ts");
    return readWeights(capabilities, file, window.aulaVoice);
  },
  isolated: crossOriginIsolated,
  events: await handlerOf(),
});
const router = siteRouter(app.shell, root, createBrowserHistory(), window);
app.start(appRouter(router), startMoment(window, root.href));
mountPages(app.shell, document, router);
