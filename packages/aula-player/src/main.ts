// The entry file of the player full, the page of `aula build` (ADR 04): the app with the files of the
// site root (the site list that the page's data names, and the bundle of each video). aula-voice in the browser is its narrator. The page is one app (#1281):
// its router (aula-player's src/pages/router.tsx) gives each view of each video its URL, and a move
// between them does not load the page again, so the engine and the narrator start one time.

import { PAGE_DATA_ID, settled } from "aula-engine";
import { FileError } from "aula-ui/crash";

import { assetResponse } from "./asset-cache.ts";
import { appRouter, siteRouter } from "./pages/router.tsx";
import { createBrowserHistory } from "@beff/aula-player";
import { mountPages } from "./pages/mount.tsx";
import { pageHost } from "./host-data.ts";
import { pageData } from "./page-data.ts";
import { frameHost, webAppOf } from "./frame-host.ts";
import { browserMode } from "./page-mode.ts";
import type { PlayerEventHandler } from "./player-events.ts";
import { siteFiles } from "./site-bundle.ts";
import { siteRoot, startOf } from "./route.ts";
import { createApp, type Platform } from "./services.ts";
import { loadNewVersion, startsPlaying } from "./site-version.ts";

// The site root, before the URL changes: a page of a video (`<video>/index.html`) has a
// `<base href>` at the root. The downloads resolve against it, because the URL can change to a
// video's.
const root = siteRoot(document);
/** The place where the first video starts, from the URL that the page opened with. */
const at = startOf(location.search);

/** The file of the site at `url`: a file that does not load is a `FileError`. */
const download = async (url: URL): Promise<Response> => {
  const response = await settled(fetch(url));
  if (response._tag === "Left") throw new FileError(url.href, response.left);
  if (!response.right.ok) throw new FileError(url.href, new Error(`HTTP ${String(response.right.status)}`));
  return response.right;
};
const data = pageData(document);
/** The host data of a site on aula-cloud, read one time now (src/host-data.ts). */
const host =
  data.host.kind === "cloud" ? pageHost(async (url) => (await download(url)).text(), data.host.data, root) : null;
/** The web app at an origin, on aula-cloud: the page listens to it from now. */
const webAppAt = webAppOf(window);

const files = siteFiles(
  async (url) => new Uint8Array(await (await download(new URL(url, root))).arrayBuffer()),
  // The name of the site list, from the page's data.
  data.list,
  // The version of aula of this page (vite.ts): it plays a video bundle of this version only.
  typeof import.meta.env.AULA_VERSION === "string" ? import.meta.env.AULA_VERSION : "",
  root,
  Promise.resolve(host),
  // A page on aula-cloud plays its one video: the web app around it has the lists.
  data.host.kind === "cloud" ? data.host.video : null,
);

/** The handler of the events of the player, for the host of the site (ADR 43). */
const handlerOf = async (): Promise<PlayerEventHandler | null | undefined> => {
  if (host != null) return frameHost(window.parent, (await host).app);
  if (data.host.kind === "static")
    return ({ plays }) => loadNewVersion(window, { root: root.href, pageDataId: PAGE_DATA_ID }, plays);
  return null;
};

// The app reads no URL: it makes the bag of capabilities of the page, and the props of its React
// part (`shell`). The router of the site is made from them, and the app starts on it. The router reads the URL of the page; each view
// reads the loaded video (#1283). It keeps a restored scroll in full on this window
// (`keepRestoredScroll` of aula-player's router.tsx).
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the window is the platform; its audio constructors take no null, the platform's callers pass null for absent options, which the constructors read as absent
const platform = window as unknown as Platform;
const webApp = host == null ? null : webAppAt((await host).app);
const app = await createApp(platform, {
  page: "full",
  files: { files: () => files },
  // A worker of the pool: the entry chunk `pool-worker` (vite.ts).
  worker: new URL(/* @vite-ignore */ AULA_FILE_POOL_WORKER, import.meta.url),
  startWorker: (url, name) => new Worker(url, { type: "module", name }),
  settings: localStorage,
  // undefined when the page is not a secure context.
  caches: window.isSecureContext ? caches : null,
  // The weight file of the default voice of the language, from the request of the page's head
  // (`voiceScript` of early.ts). Only this page has the code that reads it: a dynamic import,
  // which the player lite never loads. A page on aula-cloud has no such request: the file comes from
  // the `cdn` of the host data, as each other hosted file.
  weights: async (capabilities, file) => {
    const { readWeights } = await import("./narrator/weights.ts");
    if (host == null) return readWeights(capabilities, file, window.aulaVoice);
    const url = await files.hostedUrl(file);
    return readWeights(capabilities, { ...file, url }, () =>
      assetResponse(capabilities.assets.cache, url, (from) => capabilities.http(from)),
    );
  },
  isolated: crossOriginIsolated,
  events: await handlerOf(),
  webApp,
  mode: webApp?.mode ?? browserMode(window),
});
const router = siteRouter(app.shell, root, createBrowserHistory(), window);
app.start(appRouter(router), startsPlaying(window, root.href), at);
mountPages(document, router);
