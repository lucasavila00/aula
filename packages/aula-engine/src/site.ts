// The data of a site that `crates/aula-site` writes and the page reads (ADR 04): the element of
// a page's HTML that holds its `PageData`, the site list (`site-<hash>.json`, #1314), and the
// shapes of the list that `aula build` writes.

import type { SiteList } from "./generated/site.ts";

/** The id of the element of a page's HTML that holds its `PageData` as JSON:
 * `<script id="aula-page" type="application/json">`. `aula build` writes it. */
export const PAGE_DATA_ID = "aula-page";

/** What a site lists: its title and description, and its playlists. */
export type Listing = Pick<SiteList, "title" | "description" | "playlists"> & {
  /** Whether the site has a page of the project and one of each playlist. The page of a host has only its video. */
  readonly pages: boolean;
};
