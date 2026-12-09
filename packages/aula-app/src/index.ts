// aula-app: the web app of `aula web` and of the sites that `aula site` makes (ADR 04). Its one
// build (packages/aula-web-pages) has an entry file that calls `startApp` with `window` and the
// files of the site (`siteFiles`).
// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
// oxlint-disable-next-line import/no-unassigned-import -- the stylesheet is imported for its effect
import "./app.css";

export { startApp, type Platform } from "./services.ts";
export type { BundleResult, FilesLike, FilesModule } from "./capabilities.ts";
export { type Router, siteRoot, siteRouter } from "./route.ts";
export { siteFiles } from "./site-bundle.ts";
