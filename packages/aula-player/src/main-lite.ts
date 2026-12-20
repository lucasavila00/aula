// The entry file of the player lite, `lite.html` (#2144, #2184): the player of one video of
// aula-cloud in the card of the tool show, in a sandboxed frame that a page of any origin makes
// from a `blob:` document. The host makes each URL of `lite.html` absolute at the folder of the player (`/public/player/<player id>/`), with no
// `<base>` (the CSP of Claude has `base-uri 'self'`), and adds `<meta name="aula-site" content="…">`,
// the URL of the page of the video on its site (`/card/<token>/s/<id>/<video>/`, which the tool
// `watch` gives). The page reads no base URL of its own: the files of the player resolve from the
// URL of each module, and those of the site from the site root of that page.
//
// It is the app of src/main.ts with other capabilities. The page has an opaque origin and is not
// cross-origin isolated: it registers no service worker, reads no `localStorage`, no
// `sessionStorage` and no Cache Storage, and has no history. So:
//
// - The page's data comes from the page of the video on the site: the entry puts it in this page
//   (the `PAGE_DATA_ID` element), with no voice of the site, and `cloud/voice` as the one voice of
//   the host. The player lite plays only the cues of its build: it downloads no voice, and it has
//   no Narrator row, no dialog of the voices and no "Use recommended" banner. The code that reads
//   aula-voice's weight file is not in its chunks (src/narrator/weights.ts, test/vite.test.ts).
// - The settings are in memory (a card keeps no setting), with `cloud/voice` picked.
// - Each worker of the pool starts from a classic `blob:` script that imports the worker of the
//   player with `import()`: an opaque origin starts no worker by a URL of another origin, and
//   Chromium starts no module worker from a `blob:` URL of an opaque origin. The page shares
//   copies of its bytes with the workers.
// - The files of the site are read from the site root of the video's page, and the hosted files
//   from the origin of that page; the files cache in the HTTP cache only (they are `immutable`).
// - It plays the one video: no router, no list, no article. Its React part is only the settings
//   menu and its dialogs.
//
// The page posts no message to its parent and listens to none. An error shows the error screen of
// the app, in the frame; an error before the app starts (the link of the site expired) too.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";

import { fault, PAGE_DATA_ID } from "aula-engine";

import { crashOf, placeText, showCrash } from "./crash.ts";
import { CLOUD_VOICE } from "./narrator/page-narrator.ts";
import { pageData } from "./page-data.ts";
import { mountDialogs } from "./pages/mount.tsx";
import { bugReport } from "./report.ts";
import type { Place } from "./route.ts";
import { createApp, type Platform } from "./services.ts";
import { SETTINGS, type SettingStore, viewer, writeSetting } from "./settings.ts";
import { siteFiles } from "./site-bundle.ts";
import { uiStrings } from "./ui-catalog/index.ts";

/** Shows the error screen of `error` at `place`. */
const crashed = (error: unknown, place: string | null | undefined): void => {
  const crash = crashOf(error, place);
  showCrash(
    document,
    crash,
    {
      reload: () => {
        location.reload();
      },
      report: () =>
        bugReport({
          tag: "",
          commit: "",
          url: document.URL,
          voice: CLOUD_VOICE,
          browser: navigator.userAgent,
          crash,
          later: [],
        }),
      copy: (text) => navigator.clipboard.writeText(text),
    },
    uiStrings("en"),
  );
};
/** An error before the app has its handler (the page of the site did not load: its link expired)
 * shows the same error screen. */
const early = (event: ErrorEvent): void => {
  crashed(event.error, placeText(event.filename, event.lineno, event.colno));
};
const earlyRejection = (event: PromiseRejectionEvent): void => {
  crashed(event.reason, null);
};
addEventListener("error", early);
addEventListener("unhandledrejection", earlyRejection);

/** The URL of the page of the video on its site: the host's `<meta name="aula-site">`. */
const videoPage = new URL(
  document.querySelector('meta[name="aula-site"]')?.getAttribute("content") ??
    fault('the card has no <meta name="aula-site">', "add the URL of the video that the tool watch gives"),
);
const response = await fetch(videoPage);
if (!response.ok) {
  fault(
    `${videoPage.href}: HTTP ${String(response.status)}: ${(await response.text()).trim()}`,
    "get a new link of the video with the tool watch",
  );
}
// The page is read as the content of a `<template>`, not with DOMParser: a document of DOMParser
// keeps the CSP of the card (`base-uri 'self'` of Claude), and the `<base href>` of the page then
// violates that CSP. The content of a template sets no base URL.
const template = document.createElement("template");
template.innerHTML = await response.text();
const sitePage = template.content;
// The page of a video has a `<base href>` at the site root; the root page of a site of one video
// has none: it is at the root.
const root = new URL(sitePage.querySelector("base")?.getAttribute("href") ?? "./", videoPage);
const data = pageData({ baseURI: root.href, getElementById: (id) => sitePage.getElementById(id) });
/** The video of the card: the path of its page from the site root ("": the first video). */
const video = decodeURIComponent(
  videoPage.href.startsWith(root.href) ? videoPage.href.slice(root.href.length) : "",
).replace(/\/$/, "");

// The page's data of the card: the site's, with no voice of the site, and `cloud/voice` as the one
// voice of the host.
document.documentElement.lang = data.language;
const element =
  document.getElementById(PAGE_DATA_ID) ?? fault(`lite.html has no element #${PAGE_DATA_ID}`, "report it");
element.textContent = JSON.stringify({ ...data, voices: [] });
const voice = document.createElement("meta");
voice.name = "aula-voice";
voice.content = CLOUD_VOICE;
document.head.append(voice);

const site = siteFiles(
  async (url) => {
    const got = await fetch(new URL(url, root));
    if (!got.ok) throw new Error(`${url}: HTTP ${String(got.status)}`);
    return new Uint8Array(await got.arrayBuffer());
  },
  // The card has no changes.
  () => undefined,
  data.list,
  typeof import.meta.env.AULA_VERSION === "string" ? import.meta.env.AULA_VERSION : "",
  root,
);
// The hosted files (music stems, taggers) from the origin of the video page, the media origin of
// aula-cloud, which serves each of them at the same path as aula's host and the app (ADR 25). The
// site list can name them on the app (`cloud` of aula.json): Claude's CSP lets the card connect
// only to the media origin.
const files: typeof site = {
  ...site,
  hostedUrl: async (file) => {
    const url = new URL(await site.hostedUrl(file));
    return new URL(url.pathname, videoPage.origin).href;
  },
};

/** The settings of the card, in memory, with `cloud/voice` picked. */
const kept = new Map<string, string>();
const settings: SettingStore = {
  getItem: (key) => {
    const value = kept.get(key);
    return value == null ? null : value;
  },
  setItem: (key, value) => {
    kept.set(key, value);
  },
  removeItem: (key) => {
    kept.delete(key);
  },
};
writeSetting(settings, SETTINGS.narrator, viewer(CLOUD_VOICE));

/** The classic `blob:` script that imports the worker of the pool, made on the first start. */
let workerBlob: string | null | undefined = null;

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the window is the platform, as in main.ts
const platform = window as unknown as Platform;
const app = await createApp(platform, {
  page: "lite",
  files: { files: () => files },
  // A worker of the pool: the entry chunk `assets/<id>/pool-worker.js`, beside this file's chunk.
  worker: new URL(/* @vite-ignore */ "./pool-worker.js", import.meta.url),
  // A classic `blob:` worker that imports the worker of the pool with `import()`. Chromium fails a
  // module worker from a `blob:` URL of an opaque origin before it runs; the CSP of Claude has no
  // `data:` in `worker-src`. The pool sends a task only after the worker says it is ready. An
  // import that fails is thrown again as an error of the worker: the pool sees that it did not load.
  startWorker: (url, name) => {
    workerBlob ??= URL.createObjectURL(
      new Blob(
        [`import(${JSON.stringify(url.href)}).catch(function (e) { setTimeout(function () { throw e; }); });\n`],
        { type: "text/javascript" },
      ),
    );
    return new Worker(workerBlob, { name });
  },
  settings,
  caches: null,
  isolated: false,
});
// The app's handler takes each error from now.
removeEventListener("error", early);
removeEventListener("unhandledrejection", earlyRejection);
const place: Place = { video: video === "" ? null : video, view: "video", hash: "" };
app.start({
  current: () => place,
  push: () => undefined,
  slide: () => undefined,
  changed: () => undefined,
});
mountDialogs(app.shell, document);
