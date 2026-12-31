// The entry file of the player full, the page of `aula build` (ADR 04) and the page of a video on aula-cloud. Its start says
// which files it plays (src/page-start.ts). The page is one app (#1281):
// its router (aula-player's src/pages/router.tsx) gives each view of each video its URL, and a move
// between them does not load the page again, so the workers start one time.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";

import { PAGE_DATA_ID, VIDEO_PAGE_MARK } from "aula-engine";
import { settled } from "aula-contract/either";
import { FileError } from "aula-ui/crash";

import { hostedPage, hostedRoot, hostStart, staticPage, videoOf } from "./page-start.ts";
import { pageData } from "./page-data.ts";
import { frameHost, webAppOf } from "./frame-host.ts";
import { browserMode } from "./page-mode.ts";
import type { PlayerEventHandler } from "./player-events.ts";
import { siteFiles } from "./site-bundle.ts";
import { placeAt, siteRoot, startOf } from "./route.ts";
import { createApp, type Platform } from "./services.ts";
import { loadNewVersion, startsPlaying } from "./site-version.ts";

/** What the host of the page wrote in it: null on a static site, whose data is in the page too. */
const hosted = hostStart(document);
// The root of the router, before the URL changes: a page of a video of a static site (`<video>/index.html`) has a
// `<base href>` at the root.
const rootOf = (url: URL, video: string): URL => new URL(hostedRoot(url.pathname, video), url);
const root = hosted == null ? siteRoot(document) : rootOf(new URL(location.href), hosted.player.localId);
const start = hosted == null ? staticPage(pageData(document), document) : hostedPage(hosted);
// The page of a host has no language of its own.
document.documentElement.lang = start.language;
/** The place where the first video starts, from the URL that the page opened with. */
const at = startOf(location.search);

/** The file of the site at `url`: a file that does not load is a `FileError`. */
const download = async (url: URL): Promise<Response> => {
  const response = await settled(fetch(url));
  if (response._tag === "Left") throw new FileError(url.href, response.left);
  if (!response.right.ok) throw new FileError(url.href, new Error(`HTTP ${String(response.right.status)}`));
  return response.right;
};

const files = siteFiles(
  async (url) => new Uint8Array(await (await download(new URL(url))).arrayBuffer()),
  start,
  hosted == null ? new URL(pageData(document).list, root).href : null,
);

/** The handler of the events of the player, for the host of the site (ADR 43). */
const events: PlayerEventHandler =
  hosted == null
    ? ({ plays }) => loadNewVersion(window, { root: root.href, pageDataId: PAGE_DATA_ID }, plays)
    : frameHost(window.parent, hosted.app);

// The app reads no URL: it makes the bag of capabilities of the page, and starts at the place of the URL. The React part
// of the page (src/pages/, with the router of the site) is not in the script of the page: the page of a
// video loads it after its first picture.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the window is the platform; its audio constructors take no null, the platform's callers pass null for absent options, which the constructors read as absent
const platform = window as unknown as Platform;
const webApp = hosted == null ? null : webAppOf(window, hosted.app);
const app = createApp(platform, {
  page: "full",
  files: { files: () => files },
  paintWorker: new URL(/* @vite-ignore */ AULA_FILE_PAINT_WORKER, import.meta.url),
  bitmapWorker: new URL(/* @vite-ignore */ AULA_FILE_BITMAP_WORKER, import.meta.url),
  voiceWorker: new URL(/* @vite-ignore */ AULA_FILE_VOICE_WORKER, import.meta.url),
  startWorker: (url, name) => new Worker(url, { type: "module", name }),
  settings: localStorage,
  // undefined when the page is not a secure context.
  caches: window.isSecureContext ? caches : null,
  events,
  webApp,
  mode: webApp?.mode ?? browserMode(window),
  react: async (shell) => {
    const { showPages } = await import("./pages/site.tsx");
    // The page of a video of a host is at the folder of its files.
    const next = hosted == null ? null : (video: string) => rootOf(new URL(videoOf(start, video).files), video);
    return showPages(shell, root, next, window);
  },
});
const place = placeAt(location.pathname, root.pathname);
app.start({
  place,
  player: place.view === "video" && document.documentElement.hasAttribute(VIDEO_PAGE_MARK),
  plays: startsPlaying(window, root.href),
  first: at,
});
