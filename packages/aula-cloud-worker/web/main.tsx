// The web app in the browser: Inertia shows the component of each page that the Worker sends,
// with its props (src/inertia.ts). It has no routes and no data of its own.
// oxlint-disable-next-line import/no-unassigned-import -- the stylesheet is imported for its effect
import "@cloudflare/kumo/styles/standalone";
// oxlint-disable-next-line import/no-unassigned-import -- the stylesheet is imported for its effect
import "./app.css";

import { createInertiaApp } from "@inertiajs/react";

import { pages } from "./pages.tsx";

void createInertiaApp({
  resolve: (name) => {
    const component = pages[name];
    if (component == null) throw new Error(`the web app has no page ${name}`);
    return component;
  },
});
