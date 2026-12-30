// The entry file of the player lite, `lite-<hash>.html` (#2144, #2184): the player of one video of
// aula-cloud in the card of the tool show, in a sandboxed frame that a page of any origin makes
// from a `blob:` document. The card makes each URL of the lite page absolute at the folder of the
// player (`/aula-npm/<aula version>/`), with no `<base>` (the CSP of Claude has `base-uri
// 'self'`), and adds the `aula-start` element: the start of the player (src/page-start.ts), which the tool `watch` gives.
// The page reads no base URL of its own: the files of the player resolve from the URL of each module, and those of the
// video from the start.
//
// The embed page of aula-cloud (`<app>/embed/<key>`, docs/contracts/public-urls.md) is this page too: the server adds
// the `aula-start` element and a `<base>`, and a header gives it its sandbox.
//
// It is the app of src/main.ts with other capabilities. The page has an opaque origin: it reads no `localStorage`, no
// `sessionStorage` and no Cache Storage, and has no history. So:
//
// - Each sound is a file, as on each page of aula-cloud.
// - The settings are in memory (a card keeps no setting): the player starts with the narrator.
// - The paint worker and the bitmap worker each start from a classic `blob:` script that imports it with `import()`: an opaque origin starts no worker by a URL of another origin, and
//   Chromium starts no module worker from a `blob:` URL of an opaque origin. It has no voice worker.
// - The files of the video cache in the HTTP cache only (they are `immutable`).
// - It plays the one video: no router, no list, no article. Its React part is only the settings
//   menu and its dialogs.
//
// An error shows the error screen of the app, in the frame; an error before the app starts (the link
// of the site expired) too. The page tells its parent, the card, when a file did not load
// (src/frame-host.ts). When a person can write in the card (`takes` of the start), it also tells the card where a
// person pressed the write button and where the video paused. The aula button opens the page of the full video: the embed
// page has its URL (`page` of the start), and the card gets a message. The page listens to one message, and only as the embed
// page (`chapters` of the start): the page around it chooses a chapter (src/embed-chapter.ts).

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";

import { fault } from "aula-engine";
import { settled } from "aula-contract/either";
import { crashOf, FileError, placeText } from "aula-ui/crash";

import { BUILD_FACTS } from "./build-facts.ts";
import { chapterAtLoad, onChapter } from "./embed-chapter.ts";
import { cardOf, frameHost, openInCard } from "./frame-host.ts";
import { playerBugReport } from "./report.ts";
import { createApp, type Platform } from "./services.ts";
import type { SettingStore } from "./settings.ts";
import { siteFiles } from "./site-bundle.ts";
import { hostedPage, hostStart } from "./page-start.ts";
import { browserMode } from "./page-mode.ts";
import { uiStrings } from "./ui-catalog/index.ts";

/** Shows the error screen of `error` at `place`. */
const crashed = async (error: unknown, place: string | null | undefined): Promise<void> => {
  const crash = crashOf(error, place);
  const { showCrash } = await import("./crash.ts");
  showCrash(
    document,
    crash,
    {
      reload: () => {
        location.reload();
      },
      report: () =>
        playerBugReport({
          build: BUILD_FACTS,
          url: document.URL,
          voice: null,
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
/** An error before the app has its handler
 * shows the same error screen, and the card gets the same event. */
const stopped = (error: unknown, place: string | null | undefined): void => {
  void crashed(error, place);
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

/** What the card wrote in the page. */
const start = hostStart(document) ?? fault("the page has no start of the player", "report it");
const { player } = start;
document.documentElement.lang = player.language;
/** The file at `url`: one that does not load is a `FileError` (the link of the site expired). */
const download = async (url: URL): Promise<Response> => {
  const got = await settled(fetch(url));
  if (got._tag === "Left") throw new FileError(url.href, got.left);
  if (!got.right.ok)
    throw new FileError(url.href, new Error(`HTTP ${String(got.right.status)}: ${(await got.right.text()).trim()}`));
  return got.right;
};

const files = siteFiles(
  async (url) => new Uint8Array(await (await download(new URL(url))).arrayBuffer()),
  hostedPage(start),
  null,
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

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the window is the platform, as in main.ts
const platform = window as unknown as Platform;
const app = createApp(platform, {
  page: "lite",
  card: start.takes == null ? null : cardOf(window.parent, start.takes),
  fullVideo:
    start.page ??
    (() => {
      openInCard(window.parent);
    }),
  files: { files: () => files },
  paintWorker: new URL(/* @vite-ignore */ AULA_FILE_PAINT_WORKER, import.meta.url),
  bitmapWorker: new URL(/* @vite-ignore */ AULA_FILE_BITMAP_WORKER, import.meta.url),
  voiceWorker: null,
  // A classic `blob:` worker that imports the worker at `url` with `import()`. Chromium fails a
  // module worker from a `blob:` URL of an opaque origin before it runs; the CSP of Claude has no
  // `data:` in `worker-src`. The page sends a call only after the worker says that it is ready. An
  // import that fails is thrown again as an error of the worker: the page sees that it did not load.
  startWorker: (url, name) => {
    const script = URL.createObjectURL(
      new Blob(
        [`import(${JSON.stringify(url.href)}).catch(function (e) { setTimeout(function () { throw e; }); });\n`],
        { type: "text/javascript" },
      ),
    );
    return new Worker(script, { name });
  },
  settings,
  caches: null,
  events,
  mode: browserMode(window),
  react: async (shell) => (await import("./pages/controls.tsx")).showControls(shell, document, player.localId),
});
// The app's handler takes each error from now.
removeEventListener("error", early);
removeEventListener("unhandledrejection", earlyRejection);
const { chapters } = start;
app.start({
  place: { video: player.localId, view: "video" },
  player: true,
  plays: false,
  first: chapters == null ? null : chapterAtLoad(chapters, location.search),
});
if (chapters != null) onChapter(window, chapters, app.go);
