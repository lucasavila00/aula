// The data of a site that `crates/aula-site` writes and the page reads (ADR 04): the element of
// a page's HTML that holds its `PageData`, the site list (`site-<build id>.json`, #1314), and the
// shapes of the list that `aula site` writes and `aula web` serves.

import type { Either } from "./errors.ts";
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";
import type { SiteList, SiteListSeries, SiteListVideo } from "./generated/interfaces/aula-engine-site.js";

/** The id of the element of a page's HTML that holds its `PageData` (aula-project) as JSON:
 * `<script id="aula-page" type="application/json">`. `aula site` and `aula web` write it. */
export const PAGE_DATA_ID = "aula-page";

/** The site list (`site-<build id>.json`): the site's videos and the folder of the bundle of
 * each, or the diagnostics of its code. `aula site` stops on diagnostics, so a site always has a `Right`; `aula web` shows a
 * `Left` in the page. */
export type SiteListJson = Either<Diagnostic[], SiteList>;

/** One video the site lists: a project. */
export type Video = SiteListVideo;

/** One series the site lists: a playlist of videos, in order. */
export type Series = SiteListSeries;

/** What a site lists: the kind of its root, its title and description, and its series. A series
 * with no listed video (each a draft) is not in it. */
export type Listing = Pick<SiteList, "root" | "title" | "description" | "series">;
