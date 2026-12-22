// The web app in the browser: Inertia shows the component of each page that the Worker sends,
// with its props. `resolve` of aula-inertia checks the props with the parser of the page in
// `cloudApp`, and gives the page the bag. It has no routes and no data of its own. After a deploy,
// the next visit of an open tab gets 409 from the Worker (the version of its web app is old) and
// loads the page in full. A missing chunk and a message of the player make such a visit (ADR 43).
import type { Capabilities } from "@beff/diy";
import { createInertiaApp, router } from "@inertiajs/react";
import { cloudApp } from "aula-cloud-core";
import { inertia, resolve } from "aula-inertia/react";

import type { CloudAppCapability } from "./capabilities.ts";
import { missingChunks } from "./missing-chunks.ts";
import { versionCheck } from "./new-version.ts";
import { pages } from "./pages.tsx";
import { playerMessage } from "./player-messages.ts";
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
