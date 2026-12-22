import { expect, test } from "vitest";

import type { Listing } from "aula-engine";
import { VIEWS } from "aula-project";
import { nextOf } from "../src/library.ts";
import { viewTitle } from "../src/views.ts";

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

test("the labels of a view as the caller resolved them (#1459)", () => {
  expect(viewTitle("Course", { title: "Start Here" }, "article", "Artigo")).toBe("Start Here · Artigo");
  expect(viewTitle("Course", { title: "Start Here" }, "video", "Vídeo")).toBe("Start Here");
  expect(viewTitle("Course", null, "video", "Vídeo")).toBe("Course");
  expect(nextOf(library, "a", (position, title) => `Próximo: ${position}. ${title}`)).toEqual({
    video: library.series[0]?.videos[1],
    label: "Próximo: 2. B",
  });
  expect(VIEWS.map((view) => view.name)).toEqual(["video", "article", "slides"]);
});
