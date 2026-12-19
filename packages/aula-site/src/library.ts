// The pages of a site and their order: the root of a site is a library (the landing page,
// one row for each series), a series (its page) or a video (its player). A library has a page for
// each series at `<site>/<series>/`. A video is at `<site>/<video>/` in each repository. The number of a
// video is its place in its series. "Next" is the next video of its series, then the first video
// of the next series. Pure functions of the `Listing`: `aula site` and the app read the same.

import type { Listing, Series, Video } from "./video-types.ts";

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

/** Formats the place of a video in its series ("Video 3 of 5"), as the caller resolved it in the
 * language of its repository (#1459). */
export type PlaceLabel = (place: string, total: string) => string;

/** Formats the label of the next video's link ("Next: 4. Its title"), as the caller resolved it
 * in the language of its repository (#1459). */
export type NextLabel = (position: string, title: string) => string;

/** The title block of the video `id`: its title ("3. Its title"; a series of one video has no
 * number), the title of its series and its place in it (`place`, #1459). Empty for a video that
 * the site does not list. */
export function titleOf(
  listing: Listing,
  id: string | null | undefined,
  place: PlaceLabel,
): { title: string; series: string; meta: string } {
  const shown = id == null ? null : shownAt(listing, id);
  if (shown?.kind !== "video") return { title: "", series: "", meta: "" };
  const { video, series, index } = shown;
  const many = series.videos.length > 1;
  const at = String(index + 1);
  return {
    title: many ? `${at}. ${video.title}` : video.title,
    series: series.title,
    meta: many ? place(at, String(series.videos.length)) : "",
  };
}

/** The video after the video `id`, with the label of its link (`label`, #1459): the next video
 * of its series, else the first video of the next series. Null for the last one. */
export function nextOf(
  listing: Listing,
  id: string | null | undefined,
  label: NextLabel,
): { video: Video; label: string } | null | undefined {
  const shown = id == null ? null : shownAt(listing, id);
  if (shown?.kind !== "video") return null;
  const inSeries = shown.series.videos[shown.index + 1];
  if (inSeries != null) return { video: inSeries, label: label(String(shown.index + 2), inSeries.title) };
  const at = listing.series.indexOf(shown.series);
  const following = listing.series[at + 1]?.videos[0];
  return following == null ? null : { video: following, label: label("1", following.title) };
}

/** The series after `series` on the site of `listing`, or null for the last one. */
export function nextSeries(listing: Listing, series: Series): Series | null | undefined {
  return listing.series[listing.series.indexOf(series) + 1];
}

/** The count of the chapters of `videos`, the title cards not included. */
export const chapterCount = (videos: readonly Pick<Video, "chapters">[]): number =>
  videos.reduce((sum, video) => sum + video.chapters, 0);
