// The data of a site that `aula site` writes and `aula web` serves (ADR 04): the site bundle
// (`bundle-<build id>.json`, #1314). The engine writes it, and the page reads it: one shape.

import type { Diagnostic, Either, SiteBundle as EngineSiteBundle } from "aula-engine";

/** The site bundle (`bundle-<build id>.json`): the workspace, its listing, its code, its media
 * files, the paths of its site, the catalog and every file of the site (the site bundle too).
 * The engine writes it; the page reads it with the type of the engine's WIT record. */
export type SiteBundle = EngineSiteBundle;

/** The id of the element of a page's HTML that holds its `PageData` (aula-project) as JSON:
 * `<script id="aula-page" type="application/json">`. `aula site` and `aula web` write it. */
export const PAGE_DATA_ID = "aula-page";

/** The site bundle (`bundle-<build id>.json`): the site's workspace, or the diagnostics of its
 * code. `aula site` stops on diagnostics, so a site always has a `Right`; `aula web` shows a
 * `Left` in the page. */
export type SiteBundleJson = Either<Diagnostic[], SiteBundle>;
