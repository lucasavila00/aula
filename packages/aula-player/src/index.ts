// aula-player: the web app of `aula web` and of the sites that `aula site` makes (ADR 04). Its one
// build (packages/aula-player) has an entry file that makes the router of the site
// (`siteRouter`), calls `startApp` with `window`, the files of the site (`siteFiles`) and the
// router, and renders the React part of the page beside the player (`mountPages`, #1281).
// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
// oxlint-disable-next-line import/no-unassigned-import -- the stylesheet is imported for its effect
import "./app.css";

export { startApp, type Platform } from "./services.ts";
export type { BundleResult, FilesLike, FilesModule } from "./capabilities.ts";
export { type Router, siteRoot } from "./route.ts";
export { appRouter, siteRouter } from "./pages/router.ts";
export { createBrowserHistory } from "@tanstack/react-router";
export { mountPages } from "./pages/mount.tsx";
export { siteFiles } from "./site-bundle.ts";
