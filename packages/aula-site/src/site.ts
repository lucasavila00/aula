// The data of a site that `aula site` writes and `aula web` serves (ADR 04): the site bundle
// (`bundle-<build id>.json`, #1314) and the title of each page. The CLI writes them, and the page
// reads them: one shape, one function.

import type { NarrationLanguage, ThumbnailTheme } from "@beff/aula";
import type { Either, Diagnostic } from "aula-engine";

import type { Listing } from "./video-types.ts";

/** The workspace of a site: the name of the canonical `WorkspaceBundle` (aula-project) and the
 * path of its entry file, what the site lists (`Listing`: the kind of its root, its title and
 * description, its series and their videos, so the page lists them before the engine loads), the
 * thumbnail of each video, and the path of each static media file (`media/<path>`). */
export interface SiteBundle extends Listing {
  /** The workspace folder or zip name. */
  name: string;
  /** The path of the entry file of the code of the workspace from the site root
   * (`code/<name>-<hash>.js`): the page imports it only when the build loads a video. */
  code: string;
  /** When true, `draft: true` projects stay in the list (`--include-drafts`). */
  includeDrafts?: boolean | null | undefined;
  /** The thumbnail of each listed video, by its id. */
  thumbnails: Record<string, VideoThumbnail>;
  media: string[];
}

/** The thumbnail of a video in the site bundle (ADR 16): the entry file of its module from the
 * site root, which the page imports alone, and what it is drawn with: the theme of the video as
 * plain data and the language of the root. */
export interface VideoThumbnail {
  file: string;
  theme: ThumbnailTheme;
  language: NarrationLanguage;
}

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
