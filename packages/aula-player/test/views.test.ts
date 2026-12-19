import { expect, test } from "vitest";

import type { Listing } from "aula-engine";
import { VIEWS } from "aula-project";
import { nextOf, titleOf } from "../src/library.ts";
import { viewLabel, viewTitle } from "../src/views.ts";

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

test("the labels and the place of a view as the caller resolved them (#1459)", () => {
  expect(viewLabel("article", "Artigo")).toBe("Artigo");
  expect(viewTitle("Course", { title: "Start Here" }, "article", "Artigo")).toBe("Start Here · Artigo");
  expect(viewTitle("Course", { title: "Start Here" }, "video", "Vídeo")).toBe("Start Here");
  expect(viewTitle("Course", null, "video", "Vídeo")).toBe("Course");
  expect(titleOf(library, "b", (place, total) => `Vídeo ${place} de ${total}`)).toEqual({
    title: "2. B",
    series: "S",
    meta: "Vídeo 2 de 2",
  });
  expect(nextOf(library, "a", (position, title) => `Próximo: ${position}. ${title}`)).toEqual({
    video: library.series[0]?.videos[1],
    label: "Próximo: 2. B",
  });
  expect(VIEWS.map((view) => view.name)).toEqual(["video", "article", "slides"]);
});
