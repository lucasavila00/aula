// The web app in the browser: Inertia shows the component of each page that the server sends,
// with its props. `resolve` of aula-inertia checks the props with the parser of the page in
// `cloudApp`, and gives the page the bag. It has no routes and no data of its own. After a deploy,
// the first page that an open tab gets from the server loads in full (new-version.ts, ADR 43).
import { Capabilities } from "@beff/diy";
import { createInertiaApp, http, router } from "@inertiajs/react";
import { inertia, resolve } from "aula-inertia/react";

import { cloudApp } from "./app.ts";
import { appearance } from "./appearance.ts";
import { calendar } from "./calendar.ts";
import type { CloudAppCapability } from "./capabilities.ts";
import { missingChunks } from "./missing-chunks.ts";
import { keepVersion, versionCheck } from "./new-version.ts";
import { pages } from "./pages.tsx";
import { playerFrame, playerMessage, sendMode } from "./player-messages.ts";
import { appRoot } from "./root.tsx";

/** The version of aula: vite.config.ts defines it. */
declare const AULA_CLOUD_VERSION: string;

// The bag of the web app: the entry makes it one time.
const capabilities = Capabilities.create<CloudAppCapability>({
  inertia: inertia(cloudApp, router),
  http: (input, init) => fetch(input, init),
  clipboard: { writeText: (text) => navigator.clipboard.writeText(text) },
  appearance: appearance(window),
  calendar: calendar(window, () => window.Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone),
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

/** Whether the history has the data of a Video page at its step now. Its frame URL can have the
 * place of a link: a player that loads from it starts at that place again. */
const oldVideo = (): boolean => {
  const state: unknown = window.history.state;
  return Reflect.get(Object(Reflect.get(Object(state), "page")), "component") === "Video";
};
// A document that loads shows its own data, not that of the history.
if (oldVideo()) window.history.replaceState(null, "");
// Back or forward to a Video page is a visit to it, before Inertia shows the old data.
window.addEventListener("popstate", (event) => {
  if (!oldVideo()) return;
  event.stopImmediatePropagation();
  router.visit(window.location.href, { replace: true });
});
// The place where a link starts a video (`?at=`) is only for the player, and its frame has it now: the address
// bar loses it with no request (ADR 48).
router.on("navigate", ({ detail: { page } }) => {
  const { pathname, search } = new URL(page.url, window.location.href);
  if (page.component === "Video" && search !== "")
    router.replace({ url: pathname, preserveState: true, preserveScroll: true });
});

void createInertiaApp({
  // The home page of a stranger and the consent page have no head (document-head.tsx): they have the title of the app.
  title: (title) => (title === "" ? "aula-cloud" : title),
  resolve: resolve(capabilities, cloudApp, pages),
  setup: ({ App, props }) => {
    // The document names the files of its own version, so its version is that of the code of this tab.
    keepVersion(http, props.initialPage.version, (url) => {
      window.location.assign(url);
    });
    root.show(<App {...props} />);
  },
});
