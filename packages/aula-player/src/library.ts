// The pages of a site and their order: the root of a site is a library (the landing page,
// one row for each series), a series (its page) or a video (its player). A library has a page for
// each series at `<site>/<series>/`. A video is at `<site>/<video>/` in each repository. The number of a
// video is its place in its series. Pure functions of the `Listing`: `aula build` and the app read the same.

import type { Listing, Series, Video } from "aula-engine";

/** Every video of `listing`, in order: the order of its series, then of their videos. */
export const listedVideos = (listing: Pick<Listing, "series">): Video[] =>
  listing.series.flatMap((series) => series.videos);

/** What a path of a site shows: the landing page of a library, the page of a series, or a video
 * (the player or another view of it) with its series and its place in it (0 first). */
export type Shown =
  | { kind: "landing" }
  | { kind: "series"; series: Series }
  | { kind: "video"; video: Video; series: Series; index: number };

/** What the path of `id` shows on the site of `listing` (`id` null: the root), or null when the
 * site has no page there. */
export function shownAt(listing: Listing, id: string | null | undefined): Shown | null | undefined {
  if (id == null) {
    const [first] = listing.series;
    if (listing.root === "library") return { kind: "landing" };
    if (first == null) return null;
    if (listing.root === "series") return { kind: "series", series: first };
    const [video] = first.videos;
    return video == null ? null : { kind: "video", video, series: first, index: 0 };
  }
  for (const series of listing.series) {
    if (listing.root === "library" && series.id === id) return { kind: "series", series };
    const index = series.videos.findIndex((video) => video.id === id);
    const video = series.videos[index];
    if (video != null) return { kind: "video", video, series, index };
  }
  return null;
}

/** The count of the chapters of `videos`, the title cards not included. */
export const chapterCount = (videos: readonly Pick<Video, "chapters">[]): number =>
  videos.reduce((sum, video) => sum + video.chapters, 0);
