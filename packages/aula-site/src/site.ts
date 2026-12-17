// The data of a site that `aula site` writes and `aula web` serves (ADR 04): the site bundle
// (`bundle-<build id>.json`, #1314) and the title of each page. The CLI writes them, and the page
// reads them: one shape, one function.

import type { Either, Diagnostic, SitePaths } from "aula-engine";

import type { Listing } from "./video-types.ts";

/** The workspace of a site: the name of the canonical `WorkspaceBundle` (aula-project) and the
 * path of its entry file, what the site lists (`Listing`: the kind of its root, its title and
 * description, its series and their videos, so the page lists them before the engine loads), and
 * the path of each static media file (`media/<path>`). */
export interface SiteBundle extends Listing {
  /** The workspace folder or zip name. */
  name: string;
  /** The path of the entry file of the code of the workspace from the site root
   * (`code/<name>-<hash>.js`): the page imports it to draw a thumbnail or to load a video. */
  code: string;
  /** When true, `draft: true` projects stay in the list (`--include-drafts`). */
  includeDrafts?: boolean | null | undefined;
  media: string[];
  /** Every path of the site (`site-paths` of the engine): the page of each view of each video and
   * of each series, the Markdown file of each video, and the URL of each hosted file that the
   * page can load. The page reads its paths here and builds none. */
  paths: SitePaths;
}

/** The id of the element of a page's HTML that holds its `PageData` (aula-project) as JSON:
 * `<script id="aula-page" type="application/json">`. `aula site` and `aula web` write it. */
export const PAGE_DATA_ID = "aula-page";

/** The site bundle (`bundle-<build id>.json`): the site's workspace, or the diagnostics of its
 * code. `aula site` stops on diagnostics, so a site always has a `Right`; `aula web` shows a
 * `Left` in the page. */
export type SiteBundleJson = Either<Diagnostic[], SiteBundle>;

/** The title of a page of a site: the title of its video or of its series, or the site's title
 * for the landing page. */
export const pageTitle = (site: string, shown: { title: string } | null | undefined): string => shown?.title ?? site;

/** The media type of each kind of file of a site, by its extension: the one table of
 * `aula site`/`aula web` (the server's content type) and of the web app (the type of a clip's
 * blob). A media file is found by its first bytes too (fonts): it can have another extension. */
const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript"],
  [".css", "text/css"],
  [".json", "application/json"],
  [".md", "text/markdown; charset=utf-8"],
  [".txt", "text/plain; charset=utf-8"],
  [".wasm", "application/wasm"],
  [".bin", "application/octet-stream"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".gif", "image/gif"],
  [".mp4", "video/mp4"],
  [".webm", "video/webm"],
  [".wav", "audio/wav"],
  [".mp3", "audio/mpeg"],
  [".ttf", "font/ttf"],
  [".otf", "font/otf"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
  [".avw", "application/octet-stream"],
]);

/** The media type of the file at `file` (by its extension), or undefined when the table has
 * no type for its extension. */
export function contentType(file: string): string | undefined | null {
  const name = file.slice(Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\")) + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? CONTENT_TYPES.get(name.slice(dot).toLowerCase()) : undefined;
}
