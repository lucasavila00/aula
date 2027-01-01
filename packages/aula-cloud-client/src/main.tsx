// The web app in the browser: Inertia shows the component of each page that the server sends,
// with its props. `resolve` of aula-inertia/react checks the props with the parser of the page in
// `cloudApp`, and gives the page the bag. It has no routes and no data of its own. After a deploy,
// the first page that an open tab gets from the server loads in full (`keepVersion` of aula-inertia/new-version, ADR 43).
import { Capabilities } from "@beff/diy";
import { createInertiaApp, http, router } from "@inertiajs/react";
import { parseJson } from "aula-contract/either";
import { missingChunks } from "aula-inertia/missing-chunks";
import { keepVersion, versionCheck } from "aula-inertia/new-version";
import { inertia, resolve } from "aula-inertia/react";

import { cloudApp } from "./app.ts";
import { appearance } from "./appearance.ts";
import { calendar } from "./calendar.ts";
import type { CloudAppCapability } from "./capabilities.ts";
import { pages } from "./pages.tsx";
import { playerFrame, playerMessage, sendMode } from "./player-messages.ts";
import { appRoot } from "./root.tsx";
import { texts } from "./texts.ts";
import { timer } from "./timer.ts";
import { namesOf, withQuery } from "./use-list-search.ts";

/** The version of aula: vite.config.ts defines it. */
declare const AULA_CLOUD_VERSION: string;

/** The JSON of a page of the server. A text that is no JSON is an error of the server: it goes up. */
function pageJson(text: string): unknown {
  const page = parseJson(text);
  if (page._tag === "Left") throw page.left;
  return page.right;
}

/** The path that the server sends a visit to when the sign-in ended. */
const SIGN_IN = "/login";

// The bag of the web app: the entry makes it one time.
const capabilities = Capabilities.create<CloudAppCapability>({
  inertia: inertia(cloudApp, router, () => window.location.href),
  http: (input, init) => fetch(input, init),
  clipboard: { writeText: (text) => navigator.clipboard.writeText(text) },
  appearance: appearance(window),
  texts: texts(window.localStorage, () => window.Date.now()),
  calendar: calendar(window, () => window.Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone),
  timer: timer(window),
});

// The one handler of the page (AGENTS.md, "Errors"): an error that no code handled, in a page
// component or outside React, puts the error screen of the root in place of the page (#2266).
const root = appRoot(document, {
  version: AULA_CLOUD_VERSION,
  url: () => document.URL,
  browser: navigator.userAgent,
  reload: () => {
    window.location.reload();
  },
  copy: (text) => capabilities.clipboard.writeText(text),
  waits: (error) => chunks.waits(error),
});
window.addEventListener("error", (event) => {
  root.error(event);
});
const ask = versionCheck(
  (url, options) => {
    router.visit(url, options);
  },
  () => window.location.href,
);
const chunks = missingChunks(ask, (error) => {
  root.rejection(error);
});
window.addEventListener("vite:preloadError", (event) => {
  chunks.missing(event.payload);
});
window.addEventListener("unhandledrejection", (event) => {
  if (!chunks.waits(event.reason)) root.rejection(event.reason);
});
window.addEventListener("message", (event) => {
  playerMessage(document, event, ask);
});

capabilities.appearance.subscribe(() => {
  const frame = playerFrame(document);
  if (frame != null) sendMode(frame, capabilities.appearance.mode());
});

/** The value below `from` at the path `names`. */
const valueIn = (from: unknown, ...names: readonly string[]): unknown =>
  names.reduce((value, name): unknown => Reflect.get(Object(value), name), from);
/** A value in the state that Inertia keeps for the step of the history now. */
const inHistory = (...names: readonly string[]): unknown => valueIn(window.history.state, ...names);
/** Whether the history has the data of a Video page at its step now. Its frame URL can have the
 * place of a link: a player that loads from it starts at that place again. */
const oldVideo = (): boolean => inHistory("page", "component") === "Video";
/** Where the person was in the page of the step now. */
const oldPlace = (): { top: number; left: number } => ({
  top: Number(inHistory("documentScrollPosition", "top") ?? 0),
  left: Number(inHistory("documentScrollPosition", "left") ?? 0),
});
// A document that loads shows its own data, not that of the history, at the place where the person was.
if (oldVideo()) {
  const place = oldPlace();
  // Inertia goes to the place in the history after a reload, but not after Back from another site.
  window.history.replaceState({ documentScrollPosition: place }, "");
  router.once("navigate", () => {
    window.scrollTo(place);
  });
}
/** The path of the page on the screen. */
let shownPath = window.location.pathname;
/** The settings of the person that the server makes a page for: each one gives other data. */
const SETTINGS = ["codeMode", "language"] as const;
/** The settings of the last page with a bar. */
const shownSettings = new Map<string, unknown>();
/** Whether the page of the step now is from before a change of a setting. */
const oldSettings = (): boolean =>
  SETTINGS.some((name) => {
    const old = inHistory("page", "props", "bar", name);
    return old != null && shownSettings.has(name) && old !== shownSettings.get(name);
  });
const shows = (page: { url: string; props: unknown }): void => {
  shownPath = new URL(page.url, window.location.href).pathname;
  for (const name of SETTINGS) {
    const value = valueIn(page.props, "bar", name);
    if (value != null) shownSettings.set(name, value);
  }
  const language = valueIn(page.props, "bar", "language") ?? valueIn(page.props, "language");
  if (typeof language === "string") document.documentElement.lang = language;
};
// Back or forward to a Video page, or to a page of other settings, before Inertia shows the old data. The page opens at
// the place where the person was.
window.addEventListener("popstate", (event) => {
  const ofOldSettings = oldSettings();
  if (!oldVideo() && !ofOldSettings) return;
  event.stopImmediatePropagation();
  const { pathname, search } = window.location;
  // The page that the person leaves can still write its own place in this step.
  const place = oldPlace();
  const atPlace = (): void => {
    window.scrollTo(place);
    // The page that the person left can have put its place in this step. Inertia writes the new place only 100 ms after
    // the scroll, and a reload can come before that.
    const state: unknown = window.history.state;
    window.history.replaceState({ ...Object(state), documentScrollPosition: place }, "");
  };
  capabilities.inertia.visitQuery(pathname + search, namesOf(), {
    replace: true,
    preserveScroll: true,
    onSuccess: atPlace,
    // Another query of the same video: only its closed issues are of the query. The page stays, and its video with it.
    ...(pathname === shownPath && !ofOldSettings && { only: ["closed"], preserveState: true }),
  });
});
// The sign-in ended: the server did not run the action, and the browser goes to the sign-in. Any other place says nothing
// about a text: an action that a tab of an old version sent gets one after the server took it.
router.on("location", ({ detail: { url } }) => {
  if (url.pathname === SIGN_IN) capabilities.texts.keepSent();
});
// A visit that replaces the step of the history has no `navigate`.
router.on("success", ({ detail: { page } }) => {
  shows(page);
});
router.on("navigate", ({ detail: { page } }) => {
  const url = new URL(page.url, window.location.href);
  shows(page);
  // The place where a link starts a video (`?at=`) is only for the player, and its frame has it now: the address
  // bar loses it with no request (ADR 48).
  if (page.component === "Video" && url.searchParams.has("at"))
    router.replace({ url: withQuery(page.url, { at: null }), preserveState: true, preserveScroll: true });
});

void createInertiaApp({
  // The home page of a stranger and the consent page have no head (document-head.tsx): they have the title of the app.
  title: (title) => (title === "" ? "aula-cloud" : title),
  resolve: resolve(capabilities, cloudApp, pages),
  setup: ({ App, props }) => {
    // The document names the files of its own version, so its version is that of the code of this tab.
    keepVersion(http, props.initialPage.version, pageJson, (url, refused) => {
      if (refused) capabilities.texts.keepSent();
      window.location.assign(url);
    });
    root.show(<App {...props} />);
  },
});
