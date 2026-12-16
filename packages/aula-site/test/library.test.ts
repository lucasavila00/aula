import { expect, test } from "vitest";

import { chapterCount, listedVideos, nextOf, nextSeries, shownAt, titleOf } from "../src/library.ts";
import { fill, uiStrings } from "../src/ui-catalog/index.ts";
import type { Listing } from "../src/video-types.ts";

const ENGLISH = uiStrings("en");
const place = (at: string, total: string): string => fill(ENGLISH.title.place, { place: at, total });
const next = (position: string, title: string): string => fill(ENGLISH.next.label, { position, title });

/** A series `id` with the videos `ids`, each with 2 chapters. */
const series = (id: string, ids: readonly string[]) => ({
  id,
  title: id.toUpperCase(),
  description: null,
  videos: ids.map((video) => ({
    id: video,
    title: video.toUpperCase(),
    description: null,
    chapters: 2,
    views: ["video" as const],
  })),
});
const library: Listing = {
  root: "library",
  title: "Course",
  description: null,
  series: [series("s", ["a", "b"]), series("t", ["c"])],
};
const [first, second] = library.series;

test("what a path shows: the landing page, a series page, or a video with its series and place", () => {
  expect(shownAt(library, null)).toEqual({ kind: "landing" });
  expect(shownAt(library, "t")).toEqual({ kind: "series", series: second });
  expect(shownAt(library, "b")).toEqual({ kind: "video", video: first?.videos[1], series: first, index: 1 });
  expect(shownAt(library, "nope")).toBeNull();
  // The root of a series is its page; it has no page of a series at its id.
  const one: Listing = { ...library, root: "series", series: [series("s", ["a"])] };
  expect(shownAt(one, null)).toMatchObject({ kind: "series" });
  expect(shownAt(one, "s")).toBeNull();
  // The root of a video is its player; an empty list has nothing.
  const video: Listing = { ...library, root: "video", series: [series("a", ["a"])] };
  expect(shownAt(video, null)).toMatchObject({ kind: "video", index: 0 });
  expect(shownAt({ ...library, root: "series", series: [] }, null)).toBeNull();
});

test("the title block: a number and a place in the series only for a series of more than one video", () => {
  expect(titleOf(library, "b", place)).toEqual({ title: "2. B", series: "S", meta: "Video 2 of 2" });
  expect(titleOf(library, "c", place)).toEqual({ title: "C", series: "T", meta: "" });
  expect(titleOf(library, "s", place)).toEqual({ title: "", series: "", meta: "" });
});

test("next is the next video of the series, then the first video of the next series", () => {
  expect(nextOf(library, "a", next)).toEqual({ video: first?.videos[1], label: "Next: 2. B" });
  expect(nextOf(library, "b", next)).toEqual({ video: second?.videos[0], label: "Next: 1. C" });
  expect(nextOf(library, "c", next)).toBeNull();
  expect(nextSeries(library, library.series[0] ?? series("x", []))).toBe(second);
  expect(nextSeries(library, library.series[1] ?? series("x", []))).toBeUndefined();
});

test("the videos of a list in order, and their count of chapters", () => {
  expect(listedVideos(library).map((video) => video.id)).toEqual(["a", "b", "c"]);
  expect(chapterCount(listedVideos(library))).toBe(6);
});
