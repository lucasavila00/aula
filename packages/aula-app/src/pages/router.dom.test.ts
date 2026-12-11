import { createMemoryHistory } from "@tanstack/react-router";
import { expect, test } from "vitest";

import { appPages, type ArticleData, VIEWS } from "@beff/aula-video";
import { placeOf, siteRouter } from "./router.ts";

// The routes of the site (#1281): each URL form of a site, under a base path, opened cold.

const ROOT = new URL("https://host.example/videos/");

const INTRO: ArticleData = {
  title: "Intro",
  chapters: [],
  theme: {
    narrator: "aula/aula",
    captions: { on: true, size: "medium", position: "bottom", colors: "white-on-dark" },
    pauses: { paragraphPauseSeconds: 0.6, sentencePauseSeconds: 0.25 },
    mode: "viewer",
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true },
    background: "#0F1318",
  },
};

/** The data of the article of `video`: only intro has one. */
const article = (video: string): Promise<ArticleData> =>
  video === "intro" ? Promise.resolve(INTRO) : Promise.reject(new Error(`no article for ${video}`));

/** The router of the site at `path` (from the host), loaded. */
async function at(path: string) {
  const router = siteRouter(ROOT, { article }, createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  return router;
}

test("each URL form of a site is its place: the list, the player of a video and its article; index.html is its folder", async () => {
  const forms: [string, string, ReturnType<typeof placeOf>][] = [
    ["/videos/", "/videos/", { video: null, view: "video" }],
    ["/videos/index.html", "/videos/", { video: null, view: "video" }],
    ["/videos/intro/", "/videos/intro/", { video: "intro", view: "video" }],
    ["/videos/intro/index.html", "/videos/intro/", { video: "intro", view: "video" }],
    ["/videos/intro/article/", "/videos/intro/article/", { video: "intro", view: "article" }],
    ["/videos/intro/article/index.html", "/videos/intro/article/", { video: "intro", view: "article" }],
    ["/videos/caf%C3%A9/", "/videos/caf%C3%A9/", { video: "café", view: "video" }],
  ];
  for (const [path, shown, place] of forms) {
    const router = await at(path);
    expect([path, router.history.location.pathname, placeOf(router)]).toEqual([path, shown, place]);
  }
});

test("the section of an article stays in its URL, also from index.html", async () => {
  for (const path of ["/videos/intro/article/#c1p1", "/videos/intro/article/index.html#c1p1"]) {
    const router = await at(path);
    expect([router.history.location.pathname, router.history.location.hash]).toEqual([
      "/videos/intro/article/",
      "#c1p1",
    ]);
  }
});

test("a URL of no route is an error: the host has no page there", async () => {
  const router = await at("/videos/a/b/c/");
  expect(() => placeOf(router)).toThrow("the page has no view at");
});

test("each page of the app on a site (`appPages`, the paths that aula site writes) shows its video and its view; a path below a view is not found", async () => {
  const videos = [
    { id: "intro", views: ["video", "article"] as const },
    { id: "rates", views: ["video"] as const },
  ].map((video) => ({ ...video, views: [...video.views] }));
  for (const page of appPages(videos)) {
    const router = await at(`${ROOT.pathname}${page.path}`);
    expect([page.path, placeOf(router)]).toEqual([page.path, { video: page.video, view: page.view }]);
  }
  for (const video of videos)
    for (const view of VIEWS) {
      const router = await at(`${ROOT.pathname}${video.id}/${view.path}x/`);
      expect(() => placeOf(router)).toThrow(/no view/);
    }
});
