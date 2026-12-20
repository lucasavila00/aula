// The web app in the browser: Inertia shows the component of each page that the Worker sends,
// with its props (src/inertia.ts). It has no routes and no data of its own.
import { createInertiaApp, type ResolvedComponent } from "@inertiajs/react";

import { pages } from "./pages.tsx";
import { appRoot } from "./root.tsx";

/** The version of `@beff/aula-cloud`: vite.config.ts defines it. */
declare const AULA_CLOUD_VERSION: string;

// The one handler of the page (AGENTS.md, "Errors"): an error that no code handled, in a page
// component or outside React, puts the error screen of the root in place of the page (#2266).
const root = appRoot(document, {
  version: AULA_CLOUD_VERSION,
  url: () => document.URL,
  browser: navigator.userAgent,
  reload: () => {
    window.location.reload();
  },
  copy: (text) => navigator.clipboard.writeText(text),
});
window.addEventListener("error", (event) => {
  root.error(event);
});
window.addEventListener("unhandledrejection", (event) => {
  root.rejection(event.reason);
});

void createInertiaApp({
  resolve: (name) => {
    const component = (pages as Readonly<Record<string, ResolvedComponent | null | undefined>>)[name];
    if (component == null) throw new Error(`the web app has no page ${name}`);
    return component;
  },
  setup: ({ App, props }) => {
    root.show(<App {...props} />);
  },
});
