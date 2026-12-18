// The data of a site that `aula site` writes and `aula web` serves (ADR 04): the site bundle
// (`bundle-<build id>.json`, #1314). The CLI writes it, and the page reads it: one shape.

import type { Either, Diagnostic, NarrationCatalog, SitePaths } from "aula-engine";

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
  /** The engine's catalog (`catalog` of the engine): the narration languages, the voices and the
   * numbers that the page shares with the engine. The page has no engine on its main thread: it
   * reads them here. */
  catalog: NarrationCatalog;
  /** The path of every file of the site, this bundle too: the next `aula site` into the same
   * folder removes them (`earlier-files` of the engine). */
  files: string[];
}

/** The id of the element of a page's HTML that holds its `PageData` (aula-project) as JSON:
 * `<script id="aula-page" type="application/json">`. `aula site` and `aula web` write it. */
export const PAGE_DATA_ID = "aula-page";

/** The site bundle (`bundle-<build id>.json`): the site's workspace, or the diagnostics of its
 * code. `aula site` stops on diagnostics, so a site always has a `Right`; `aula web` shows a
 * `Left` in the page. */
export type SiteBundleJson = Either<Diagnostic[], SiteBundle>;
