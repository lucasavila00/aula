// The data of a site that `crates/aula-site` writes and the page reads (ADR 04): the element of
// a page's HTML that holds its `PageData`, the site list (`site-<hash>.json`, #1314), and the
// shapes of the list that `aula build` writes.

import type { SiteList, SiteListPlaylist, SiteListVideo } from "./generated/site.ts";

/** The id of the element of a page's HTML that holds its `PageData` as JSON:
 * `<script id="aula-page" type="application/json">`. `aula build` writes it. */
export const PAGE_DATA_ID = "aula-page";

/** One video the site lists: a project. */
export type Video = SiteListVideo;

/** One playlist that the site lists: videos, in order. */
export type Playlist = SiteListPlaylist;

/** What a site lists: the kind of its root, its title and description, and its playlists. */
export type Listing = Pick<SiteList, "root" | "title" | "description" | "playlists">;
