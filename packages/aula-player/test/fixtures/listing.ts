// What a site lists (`Listing` of aula-site), for the tests: a video, a series, and a site whose
// root is one series (the shape of a root `AulaSeries`) or a library of series.

import type { SitePaths } from "aula-engine";
import type { Listing, Series, Video, ViewName } from "aula-site";

/** The video `id` titled `title`, with `views`, 2 chapters and no description unless given. */
export const video = (
  id: string,
  title: string,
  views: ViewName[],
  more?: Partial<Pick<Video, "chapters" | "description">> | null | undefined,
): Video => ({ id, title, description: null, chapters: 2, views, ...more });

/** The series `id` titled `title`, with `videos`. */
export const series = (
  id: string,
  title: string,
  videos: Video[],
  description?: string | null | undefined,
): Series => ({
  id,
  title,
  description,
  videos,
});

/** A site whose root is one series titled `title` (its id `course`), with `videos`. */
export const seriesListing = (title: string, videos: Video[]): Listing => ({
  root: "series",
  title,
  description: null,
  series: [series("course", title, videos)],
});

/** A site whose root is a library titled `title`, with `all` its series. */
export const library = (title: string, all: Series[], description?: string | null | undefined): Listing => ({
  root: "library",
  title,
  description,
  series: all,
});

/** The paths of the site of `listing`, as the engine's `site-paths` makes them for these plain
 * ids: the page of each view of each video, and the Markdown file of each video with an article. */
export const sitePathsOf = (listing: Listing): SitePaths => ({
  list: "site-test.json",
  series: [],
  videos: listing.series.flatMap((one) =>
    one.videos.map((shown) => ({
      id: shown.id,
      views: shown.views.map((view) => {
        const folder = view === "video" ? "" : `${view}/`;
        const root = view === "video" ? "../" : "../../";
        return { href: `${shown.id}/${folder}`, file: `${shown.id}/${folder}index.html`, root };
      }),
      bundle: `${shown.id}/`,
      ...(shown.views.includes("article")
        ? { markdown: { href: `${shown.id}/index.md`, file: `${shown.id}/index.md`, root: "../" } }
        : {}),
    })),
  ),
  hosted: [],
});
