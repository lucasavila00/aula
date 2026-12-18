// The data of a site that `aula site` writes and `aula web` serves (ADR 04): the site list
// (`site-<build id>.json`, #1314). The engine writes it, and the page reads it: one shape.

import type { Diagnostic, Either, SiteList } from "aula-engine";

/** The id of the element of a page's HTML that holds its `PageData` (aula-project) as JSON:
 * `<script id="aula-page" type="application/json">`. `aula site` and `aula web` write it. */
export const PAGE_DATA_ID = "aula-page";

/** The site list (`site-<build id>.json`): the site's videos and the folder of the bundle of
 * each, or the diagnostics of its code. `aula site` stops on diagnostics, so a site always has a `Right`; `aula web` shows a
 * `Left` in the page. */
export type SiteListJson = Either<Diagnostic[], SiteList>;
