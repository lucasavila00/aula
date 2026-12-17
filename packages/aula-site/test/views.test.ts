import { expect, test } from "vitest";

import { nextOf, titleOf } from "../src/library.ts";
import { fill, uiStrings } from "../src/ui-catalog/index.ts";
import type { Listing } from "../src/video-types.ts";

import { chapterLabel, viewLabel, viewsOf, viewTitle, VIEWS } from "../src/views.ts";

const ENGLISH = uiStrings("en");

test("the views of a video: the player, and the article and the slides unless its theme turns them off (#1262)", () => {
  const accent = { light: "#0B57D0", dark: "#8AB4F8" };
  expect(viewsOf({ accent, article: true, slides: true })).toEqual(["video", "article", "slides"]);
  expect(viewsOf({ accent, article: false, slides: true })).toEqual(["video", "slides"]);
  expect(viewsOf({ accent, article: true, slides: false })).toEqual(["video", "article"]);
  expect(viewsOf({ accent, article: false, slides: false })).toEqual(["video"]);
});

test("the title of each view: the player has the title of its video, or the site's for the list; the article adds its label", () => {
  const video = { title: "Start Here" };
  expect(viewTitle("Course", video, "video", ENGLISH.views.video)).toBe("Start Here");
  expect(viewTitle("Course", null, "video", ENGLISH.views.video)).toBe("Course");
  expect(viewTitle("Course", video, "article", ENGLISH.views.article)).toBe("Start Here · Article");
  expect(viewTitle("Course", video, "slides", ENGLISH.views.slides)).toBe("Start Here · Slides");
});

test("the name of a chapter row: its number (0 for the title card), its start in the player, and its title", () => {
  expect(chapterLabel(0, "Start Here", null)).toBe("0. Start Here");
  expect(chapterLabel(2, "The bundle", "1:05")).toBe("2. 1:05 The bundle");
});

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
