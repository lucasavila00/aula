// The web app in the browser: Inertia shows the component of each page that the Worker sends,
// with its props. `resolve` of aula-inertia checks the props with the parser of the page in
// `cloudApp`, and gives the page the bag. It has no routes and no data of its own. After a deploy,
// the next visit of an open tab gets 409 from the Worker (the version of its web app is old) and
// loads the page again; a chunk of the old build that is gone loads the page again once.
import type { Capabilities } from "@beff/diy";
import { createInertiaApp, router } from "@inertiajs/react";
import { cloudApp } from "aula-cloud-core";
import { inertia, resolve } from "aula-inertia/react";

import type { CloudAppCapability } from "./capabilities.ts";
import { pages } from "./pages.tsx";
import { appRoot } from "./root.tsx";

/** The version of `@beff/aula-cloud`: vite.config.ts defines it. */
declare const AULA_CLOUD_VERSION: string;

// The bag of the web app: the entry makes it one time, as `create` does in the Worker.
const capabilities: Capabilities<CloudAppCapability> = {
  inertia: inertia(cloudApp, router),
  http: (input, init) => fetch(input, init),
  clipboard: { writeText: (text) => navigator.clipboard.writeText(text) },
};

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
window.addEventListener("unhandledrejection", (event) => {
  root.rejection(event.reason);
});

/** A failed chunk loads the page again only once in this time: a second failure shows its error. */
const RELOAD_MS = 10_000;

window.addEventListener("vite:preloadError", (event) => {
  const key = `aula-cloud-reloaded:${window.location.pathname}${window.location.search}`;
  if (Date.now() - Number(window.sessionStorage.getItem(key) ?? 0) < RELOAD_MS) return;
  window.sessionStorage.setItem(key, String(Date.now()));
  event.preventDefault();
  window.location.reload();
});

// The frame URL of a Video page holds a single-use grant: back or forward to one asks the Worker
// for the page again, with a new grant.
router.on("navigate", (event) => {
  if (event.detail.type === "history" && event.detail.page.component === "Video") router.reload();
});

void createInertiaApp({
  resolve: resolve(capabilities, cloudApp, pages),
  setup: ({ App, props }) => {
    root.show(<App {...props} />);
  },
});
