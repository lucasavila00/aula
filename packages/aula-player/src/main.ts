// The entry file of the player full, the page of `aula build` (ADR 04) and the page of a video on aula-cloud, whose
// `aula-full` element has the start data (src/host-data.ts): the app with the files of the
// site root (the site list that the page's data names, and the bundle of each video). The page is one app (#1281):
// its router (aula-player's src/pages/router.tsx) gives each view of each video its URL, and a move
// between them does not load the page again, so the engine and the narrator start one time.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";

import { PAGE_DATA_ID, settled, VIDEO_PAGE_MARK } from "aula-engine";
import { FileError } from "aula-ui/crash";

import { fullStart, pageHost, prebuiltSite } from "./host-data.ts";
import { pageData, putPageData } from "./page-data.ts";
import { frameHost, webAppOf } from "./frame-host.ts";
import { browserMode } from "./page-mode.ts";
import type { PlayerEventHandler } from "./player-events.ts";
import { siteFiles } from "./site-bundle.ts";
import { placeAt, siteRoot, startOf } from "./route.ts";
import { createApp, type Platform } from "./services.ts";
import { loadNewVersion, startsPlaying } from "./site-version.ts";

/** The start data of a page that a host wrote: null on a static site. */
const start = fullStart(document);
// The site root, before the URL changes: a page of a video of a static site (`<video>/index.html`) has a
// `<base href>` at the root. The downloads resolve against it, because the URL can change to a
// video's.
const root = start == null ? siteRoot(document) : new URL(start.site);
/** The place where the first video starts, from the URL that the page opened with. */
const at = startOf(location.search);

/** The file of the site at `url`: a file that does not load is a `FileError`. */
const download = async (url: URL): Promise<Response> => {
  const response = await settled(fetch(url));
  if (response._tag === "Left") throw new FileError(url.href, response.left);
  if (!response.right.ok) throw new FileError(url.href, new Error(`HTTP ${String(response.right.status)}`));
  return response.right;
};
/** The web app of the host data, on aula-cloud: the page listens to it from now. */
const webAppAt = webAppOf(window);
const data =
  start == null ? pageData(document) : putPageData(document, await (await download(new URL(start.page, root))).text());
/** The host data of a site on aula-cloud, read one time now (src/host-data.ts). */
const host =
  data.host.kind === "cloud" ? pageHost(async (url) => (await download(url)).text(), data.host.data, root) : null;

const files = siteFiles(
  async (url) => new Uint8Array(await (await download(new URL(url, root))).arrayBuffer()),
  // The name of the site list, from the page's data.
  data.list,
  // The version of aula of this page (vite.ts): it plays a video bundle of this version only.
  typeof import.meta.env.AULA_VERSION === "string" ? import.meta.env.AULA_VERSION : "",
  root,
  () => prebuiltSite(data.host, host, root),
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

// The app reads no URL: it makes the bag of capabilities of the page, and starts at the place of the URL. The React part
// of the page (src/pages/, with the router of the site) is not in the script of the page: the page of a prebuilt
// video loads it after its first picture.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the window is the platform; its audio constructors take no null, the platform's callers pass null for absent options, which the constructors read as absent
const platform = window as unknown as Platform;
const webApp = host == null ? null : webAppAt(await host);
const app = await createApp(platform, {
  page: "full",
  files: { files: () => files, voices: () => import("./narrator/live-voices.ts") },
  // A worker of the pool: the entry chunk `pool-worker`, or `saved-worker` on a prebuilt page (vite.ts).
  worker: new URL(
    /* @vite-ignore */ data.live == null ? AULA_FILE_SAVED_WORKER : AULA_FILE_POOL_WORKER,
    import.meta.url,
  ),
  startWorker: (url, name) => new Worker(url, { type: "module", name }),
  settings: localStorage,
  // undefined when the page is not a secure context.
  caches: window.isSecureContext ? caches : null,
  isolated: crossOriginIsolated,
  events: await handlerOf(),
  webApp,
  mode: webApp?.mode ?? browserMode(window),
  react: async (shell) => (await import("./pages/site.tsx")).showPages(shell, root, window),
});
const place = placeAt(location.pathname, root.pathname);
app.start({
  place,
  player: place.view === "video" && document.documentElement.hasAttribute(VIDEO_PAGE_MARK),
  plays: startsPlaying(window, root.href),
  first: at,
});
