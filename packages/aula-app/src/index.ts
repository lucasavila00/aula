// aula-app: the web app, shared by its two builds (packages/aula-web-node for `aula web`,
// packages/aula-web-pages for GitHub Pages). A build's entry file calls `startApp` with
// `window`, its default settings and its files module.
// oxlint-disable-next-line import/no-unassigned-import -- the stylesheet is imported for its effect
import "./app.css";

export { startApp, type Platform } from "./services.ts";
export type { FilesLike, FilesModule } from "./capabilities.ts";
export type { ChangeEvent, Folders } from "@beff/aula-cli/src/web/types.ts";
export type { Settings, NarratorSetting } from "./settings.ts";
export { fileIn, folderIn } from "./handles.ts";
