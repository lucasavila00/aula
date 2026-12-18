import { expect, test } from "vitest";

import { nextOf, titleOf } from "../src/library.ts";
import { fill, uiStrings } from "../src/ui-catalog/index.ts";
import type { Listing } from "../src/video-types.ts";

import { viewLabel, viewTitle, VIEWS } from "../src/views.ts";

const ENGLISH = uiStrings("en");

/** A series `id` with the videos `ids`. */
const series = (id: string, ids: readonly string[]) => ({
  id,
  title: id.toUpperCase(),
  description: null,
  videos: ids.map((video) => ({
    id: video,
    title: video.toUpperCase(),
    description: null,
    chapters: 1,
    views: ["video" as const],
  })),
});
const library: Listing = {
  root: "library",
  title: "Course",
  description: null,
  series: [series("s", ["a", "b"]), series("t", ["c"])],
};

test("the labels and the place of a view as the caller resolved them (#1459); English by default", () => {
  const strings = uiStrings("pt-BR");
  expect(viewLabel("article", strings.views.article)).toBe("Artigo");
  expect(viewLabel("article", ENGLISH.views.article)).toBe("Article");
  expect(viewTitle("Course", { title: "Start Here" }, "article", strings.views.article)).toBe("Start Here · Artigo");
  expect(viewTitle("Course", { title: "Start Here" }, "article", ENGLISH.views.article)).toBe("Start Here · Article");
  expect(titleOf(library, "b", (place, total) => fill(strings.title.place, { place, total }))).toEqual({
    title: "2. B",
    series: "S",
    meta: "Vídeo 2 de 2",
  });
  expect(nextOf(library, "a", (position, title) => fill(strings.next.label, { position, title }))).toEqual({
    video: library.series[0]?.videos[1],
    label: "Próximo: 2. B",
  });
  expect(VIEWS.map((view) => view.name)).toEqual(["video", "article", "slides"]);
});
