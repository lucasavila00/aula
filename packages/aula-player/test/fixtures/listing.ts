// What a site lists (`Listing` of aula-engine), for the tests: a video, a series, and a site whose
// root is one series (the shape of a repository that exports an `AulaSeries`) or a library of series.

import type { Listing, Series, Video, ViewName } from "aula-engine";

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
