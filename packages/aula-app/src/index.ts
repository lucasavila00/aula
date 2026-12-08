// aula-app: the web app, shared by its two builds (packages/aula-web-node for `aula web`,
// packages/aula-web-pages for the sites that `aula site` makes). A build's entry file calls `startApp` with
// `window` and its files module.
// oxlint-disable-next-line import/no-unassigned-import -- the stylesheet is imported for its effect
import "./app.css";

export { startApp, type Platform } from "./services.ts";
export type { BundleResult, FilesLike, FilesModule } from "./capabilities.ts";
export { type Router, siteRoot, siteRouter } from "./route.ts";
export { siteBundle } from "./site-bundle.ts";
export { zipName } from "./zip.ts";
