// The entry file of the player lite, `lite-<hash>.html` (#2144, #2184): the player of one video of
// aula-cloud in the card of the tool show, in a sandboxed frame that a page of any origin makes
// from a `blob:` document. The card makes each URL of the lite page absolute at the folder of the
// player (`/aula-npm/<aula version>/`), with no `<base>` (the CSP of Claude has `base-uri
// 'self'`), and adds the `aula-lite` element: the lite start data of the contract (the site root, the
// video and its page, which the tool `watch` gives; src/host-data.ts). The page reads no base URL
// of its own: the files of the player resolve from the URL of each module, and those of the site
// from the `site` of the lite start data.
//
// The embed page of aula-cloud (`<media>/embed/<key>`, docs/contracts/public-urls.md) is this page too: the server adds
// the `aula-lite` element and a `<base>`, and a header gives it its sandbox.
//
// It is the app of src/main.ts with other capabilities. The page has an opaque origin and is not
// cross-origin isolated: it registers no service worker, reads no `localStorage`, no
// `sessionStorage` and no Cache Storage, and has no history. So:
//
// - The page's data comes from the page of the video on the site: the entry puts it in this page
//   (the `PAGE_DATA_ID` element). The page is prebuilt, as each page of aula-cloud.
// - The settings are in memory (a card keeps no setting): the player starts with the narrator.
// - Each worker of the pool starts from a classic `blob:` script that imports the worker of the
//   player with `import()`: an opaque origin starts no worker by a URL of another origin, and
//   Chromium starts no module worker from a `blob:` URL of an opaque origin. The page shares
//   copies of its bytes with the workers.
// - The files of the site are read from the site root, and the saved scenes and final
//   sounds from the URL of the host data; the files cache in the HTTP cache only (they are `immutable`).
// - It plays the one video: no router, no list, no article. Its React part is only the settings
//   menu and its dialogs.
//
// An error shows the error screen of the app, in the frame; an error before the app starts (the link
// of the site expired) too. The page tells its parent, the card, when a file did not load
// (src/frame-host.ts). When the card takes a comment (`comment` of the start data), it also tells the card where a
// person pressed the comment button and where the video paused. It listens to no message.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";

import { fault, PAGE_DATA_ID, settled } from "aula-engine";
import { crashOf, FileError, placeText } from "aula-ui/crash";

import { showCrash } from "./crash.ts";
import { cardOf, frameHost } from "./frame-host.ts";
import { pageDataOf } from "./page-data.ts";
import { mountControls } from "./pages/mount.tsx";
import { bugReport } from "./report.ts";
import type { Place } from "./route.ts";
import { createApp, type Platform } from "./services.ts";
import type { SettingStore } from "./settings.ts";
import { siteFiles } from "./site-bundle.ts";
import { liteStart, pageHost } from "./host-data.ts";
import { browserMode } from "./page-mode.ts";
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
          voice: "the voice of the build of aula-cloud",
          browser: navigator.userAgent,
          crash,
          later: [],
        }),
      copy: (text) => navigator.clipboard.writeText(text),
    },
    uiStrings("en"),
  );
};
/** The handler of the events of the player: messages to the card. The origin of the card is opaque or
 * of the chat app, and the page cannot know it: so the target is `*`, and the message has no secret. */
const events = frameHost(window.parent, "*");
/** An error before the app has its handler (the page of the site did not load: its link expired)
 * shows the same error screen, and the card gets the same event. */
const stopped = (error: unknown, place: string | null | undefined): void => {
  crashed(error, place);
  const { missingFile } = crashOf(error, place);
  if (missingFile != null) void events({ kind: "file-missing", file: missingFile, plays: () => false });
};
const early = (event: ErrorEvent): void => {
  stopped(event.error, placeText(event.filename, event.lineno, event.colno));
};
const earlyRejection = (event: PromiseRejectionEvent): void => {
  stopped(event.reason, null);
};
addEventListener("error", early);
addEventListener("unhandledrejection", earlyRejection);

/** The lite start data of the card: the site root, the video and its page. */
const start = liteStart(document);
const root = new URL(start.site);
// The variant `filled` of the stylesheet: the player has no margin and no round corners.
document.documentElement.toggleAttribute("data-fills", start.fills);
/** The file at `url`: one that does not load is a `FileError` (the link of the site expired). */
const download = async (url: URL): Promise<Response> => {
  const got = await settled(fetch(url));
  if (got._tag === "Left") throw new FileError(url.href, got.left);
  if (!got.right.ok)
    throw new FileError(url.href, new Error(`HTTP ${String(got.right.status)}: ${(await got.right.text()).trim()}`));
  return got.right;
};
const data = pageDataOf(document, await (await download(new URL(start.page, root))).text(), root);
const host = pageHost(
  async (url) => (await download(url)).text(),
  data.host.kind === "cloud" ? data.host.data : fault("the card needs host data", "open a video on aula-cloud"),
  root,
);
await host;
document.documentElement.lang = data.language;
const element =
  document.getElementById(PAGE_DATA_ID) ?? fault(`the lite page has no element #${PAGE_DATA_ID}`, "report it");
element.textContent = JSON.stringify(data);

const files = siteFiles(
  async (url) => new Uint8Array(await (await download(new URL(url, root))).arrayBuffer()),
  data.list,
  typeof import.meta.env.AULA_VERSION === "string" ? import.meta.env.AULA_VERSION : "",
  root,
  async () => (await host).prebuilt,
  start.video,
);

/** The settings of the card, in memory: none is kept, so the player starts with the narrator. */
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

/** The classic `blob:` script that imports the worker of the pool, made on the first start. */
let workerBlob: string | null | undefined = null;

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the window is the platform, as in main.ts
const platform = window as unknown as Platform;
const app = await createApp(platform, {
  page: "lite",
  card: start.comment ? cardOf(window.parent) : null,
  files: { files: () => files, voices: () => fault("the card has no voice of the browser", "report it") },
  // A worker of the pool: the entry chunk `saved-worker` (vite.ts).
  worker: new URL(/* @vite-ignore */ AULA_FILE_SAVED_WORKER, import.meta.url),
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
  events,
  mode: browserMode(window),
});
// The app's handler takes each error from now.
removeEventListener("error", early);
removeEventListener("unhandledrejection", earlyRejection);
const place: Place = { video: start.video, view: "video" };
app.start(
  {
    current: () => place,
    push: () => undefined,
    changed: () => undefined,
  },
  false,
);
mountControls(app.shell, document);
