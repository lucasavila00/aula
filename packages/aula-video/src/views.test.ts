import { expect, test } from "vitest";

import { fill, uiStrings } from "./ui-catalog/index.ts";

import {
  chapterLabel,
  markdownHref,
  nextOf,
  titleOf,
  viewHref,
  viewLabel,
  viewsOf,
  viewTitle,
  VIEWS,
  viewOf
} from "./views.ts";
import { Video } from "./video-types.ts";


const ENGLISH = uiStrings("en");
const enPlace = (place: string, total: string): string => fill(ENGLISH.title.place, { place, total });
const enNext = (position: string, title: string): string => fill(ENGLISH.next.label, { position, title });

test("the URL of each view of a video, from the site root", () => {
  expect(viewHref("start-here", "video")).toBe("start-here/");
  expect(viewHref("start-here", "article")).toBe("start-here/article/");
  expect(viewHref("start-here", "slides")).toBe("start-here/slides/");
  expect(viewHref("next steps", "video")).toBe("next%20steps/");
});

test("the views of a video: the player, and the article and the slides unless its theme turns them off (#1262)", () => {
  const accent = { light: "#0B57D0", dark: "#8AB4F8" };
  expect(viewsOf({ accent, article: true, slides: true })).toEqual(["video", "article", "slides"]);
  expect(viewsOf({ accent, article: false, slides: true })).toEqual(["video", "slides"]);
  expect(viewsOf({ accent, article: true, slides: false })).toEqual(["video", "article"]);
  expect(viewsOf({ accent, article: false, slides: false })).toEqual(["video"]);
});

test("the Markdown file of a video, resolved from the root and from each of its routes, and the MD segment is not a view (#1263)", () => {
  const target = "https://host.example/site/start-here/index.md";
  // From the site root, and from the player and the article of the same video.
  expect(new URL(markdownHref("start-here", null), "https://host.example/site/").href).toBe(target);
  expect(
    new URL(markdownHref("start-here", { video: "start-here", view: "video" }), "https://host.example/site/start-here/")
      .href,
  ).toBe(target);
  expect(
    new URL(
      markdownHref("start-here", { video: "start-here", view: "article" }),
      "https://host.example/site/start-here/article/",
    ).href,
  ).toBe(target);
  // From the article of another video: up to the site root, then down to this one.
  expect(
    new URL(
      markdownHref("start-here", { video: "next steps", view: "article" }),
      "https://host.example/site/next%20steps/article/",
    ).href,
  ).toBe(target);
  expect(
    new URL(markdownHref("a&b", { video: "a&b", view: "article" }), "https://host.example/site/a%26b/article/")
      .pathname,
  ).toBe("/site/a%26b/index.md");
  expect(VIEWS.map((view) => view.name)).toEqual(["video", "article", "slides"]);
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

test("the title block and the next video of a list: a number and a place only in a list of more than one", () => {
  const videos = [
    { id: "a", title: "A", sections: [], views: ["video" as const] },
    { id: "b", title: "B", sections: [{ id: "s", title: "S" }], views: ["video" as const] },
  ];
  expect(titleOf(videos, 1, enPlace)).toEqual({ title: "2. B", meta: "S · Video 2 of 2" });
  expect(titleOf(videos.slice(0, 1), 0, enPlace)).toEqual({ title: "A", meta: "" });
  expect(nextOf(videos, 0, enNext)).toEqual({ video: videos[1], label: "Next: 2. B" });
  expect(nextOf(videos, 1, enNext)).toBeNull();
});

test("the labels and the place of a view as the caller resolved them (#1459); English by default", () => {
  const strings = uiStrings("pt-BR");
  expect(viewLabel("article", strings.views.article)).toBe("Artigo");
  expect(viewLabel("article", ENGLISH.views.article)).toBe("Article");
  expect(viewTitle("Course", { title: "Start Here" }, "article", strings.views.article)).toBe("Start Here · Artigo");
  expect(viewTitle("Course", { title: "Start Here" }, "article", ENGLISH.views.article)).toBe("Start Here · Article");
  const videos = [
    { id: "a", title: "A", sections: [], views: ["video" as const] },
    { id: "b", title: "B", sections: [{ id: "s", title: "S" }], views: ["video" as const] },
  ];
  expect(titleOf(videos, 1, (place, total) => fill(strings.title.place, { place, total }))).toEqual({
    title: "2. B",
    meta: "S · Vídeo 2 de 2",
  });
  expect(nextOf(videos, 0, (position, title) => fill(strings.next.label, { position, title }))).toEqual({
    video: videos[1],
    label: "Próximo: 2. B",
  });
  expect(VIEWS.map((view) => view.name)).toEqual(["video", "article", "slides"]);
});
