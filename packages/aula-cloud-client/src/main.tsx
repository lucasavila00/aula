// The web app in the browser: Inertia shows the component of each page that the Worker sends,
// with its props. `resolve` of aula-inertia checks the props with the parser of the page in
// `cloudApp`, and gives the page the bag. It has no routes and no data of its own. After a deploy,
// the next visit of an open tab gets 409 from the Worker (the version of its web app is old) and
// loads the page in full. A chunk that is missing makes such a visit to the URL of the page (ADR 43).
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
/** The errors of the chunks that are missing, while the visit below asks the Worker. */
let held: unknown[] | null | undefined = null;
/** True after an answer with no new version: from then, the error of a chunk is as each error. */
let answered = false;
window.addEventListener("unhandledrejection", (event) => {
  if (held?.includes(event.reason) !== true) root.rejection(event.reason);
});

// Vite sends this event for a chunk that does not load. The Worker answers the visit with 409 when
// it has a new version, and Inertia then loads the page in full. Another answer shows the error.
window.addEventListener("vite:preloadError", (event) => {
  if (answered) return;
  if (held != null) {
    held.push(event.payload);
    return;
  }
  const missing: unknown[] = [event.payload];
  held = missing;
  const show = (): false => {
    answered = true;
    held = null;
    for (const error of missing) root.rejection(error);
    return false;
  };
  router.visit(window.location.href, {
    replace: true,
    preserveScroll: true,
    preserveState: true,
    onSuccess: () => void show(),
    onHttpException: show,
    onNetworkError: show,
  });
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
