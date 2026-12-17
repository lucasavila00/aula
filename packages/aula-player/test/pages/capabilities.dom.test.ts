import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import { Capabilities } from "@beff/diy";

import { type ArticleCapability, Article } from "../../src/pages/article.tsx";
import { ListPage, type ListPageCapability } from "../../src/pages/library.tsx";
import { Side, type SideColumnCapability } from "../../src/pages/side.tsx";
import { Slides, type SlidesViewCapability } from "../../src/pages/slides.tsx";
import type { ViewData } from "../../src/pages/router.tsx";
import { library, series, seriesListing, video } from "../fixtures/listing.ts";
import { pageBag, shown } from "../fixtures/page.ts";

// Each page component renders with a bag that has only the capabilities that it declares: no
// context, and no other capability of the page. The bag of the page (`pageBag`) gives the
// services; each test picks the ones of its component. A route of the test gives the URL that the
// component reads (its video and the data of its view).

const LOADED = {
  titles: ["Intro", "A dot appears", "Two dots"],
  paragraphs: [[], ["A dot appears.", "It moves."], ["Two dots."]],
};

const COURSE = seriesListing("Course", [video("intro", "Intro", ["video", "article", "slides"])]);

/** A page with the loaded video intro of `COURSE`. */
function loadedPage() {
  const bag = pageBag({ intro: LOADED }, null, [], "en");
  shown(() => {
    bag.page.siteTitle("Course");
    bag.page.videos(COURSE);
    bag.page.pick("intro");
    bag.page.chapters(
      LOADED.titles.map((title, at) => ({ title, start: at })),
      LOADED.titles.length,
    );
    bag.page.paragraphs(LOADED.paragraphs);
  });
  return bag;
}

/** Renders `view` at `path` (from the root `/`), on a router whose one route is the view
 * `view` of a video; the React root renders into `document.body`. */
async function renderAt(path: string, data: ViewData, view: () => ReactNode) {
  const root = createRootRoute({ component: view });
  const page = createRoute({
    getParentRoute: () => root,
    path: "/$video/$view/",
    loader: () => data,
  });
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  const container = document.createElement("div");
  document.body.append(container);
  const react = createRoot(container);
  flushSync(() => {
    react.render(createElement(RouterProvider, { router }));
  });
  return { [Symbol.dispose]: () => react.unmount() };
}

test("the side column renders with only side, ui, strings and playback", async () => {
  const { capabilities } = loadedPage();
  const only = Capabilities.create<SideColumnCapability>({
    side: capabilities.side,
    ui: capabilities.ui,
    strings: capabilities.strings,
    playback: capabilities.playback,
  });
  using _ = await renderAt("/intro/video/", { view: "video" }, () => createElement(Side, { capabilities: only }));
  expect(document.querySelector(".side .video-title")?.textContent).toBe("Intro");
});

test("the article renders with only side, getStills and splash", async () => {
  const { capabilities, settled } = loadedPage();
  const only = Capabilities.create<ArticleCapability>({
    side: capabilities.side,
    getStills: capabilities.getStills,
    splash: capabilities.splash,
  });
  using _ = await renderAt("/intro/article/", { view: "article" }, () =>
    createElement(Article, { capabilities: only }),
  );
  expect(document.querySelector("article h1")?.textContent).toBe("Intro");
  expect(settled()).toBe(1);
});

test("the slides render with only side, getSlides and strings", async () => {
  const { capabilities } = loadedPage();
  const only = Capabilities.create<SlidesViewCapability>({
    side: capabilities.side,
    getSlides: capabilities.getSlides,
    strings: capabilities.strings,
  });
  using _ = await renderAt("/intro/slides/", { view: "slides" }, () => createElement(Slides, { capabilities: only }));
  expect(document.querySelector("section.slides")?.getAttribute("aria-label")).toBe("Slides");
});

test("the page of the list renders with only strings, playback, getStills and splash", async () => {
  const { capabilities, settled } = pageBag({}, null, [], "en");
  const only = Capabilities.create<ListPageCapability>({
    strings: capabilities.strings,
    playback: capabilities.playback,
    getStills: capabilities.getStills,
    splash: capabilities.splash,
  });
  const listing = library("Aula fixtures", [series("basics", "Basics", [video("first", "First", ["video"])])]);
  using _ = await renderAt("/basics/video/", { view: "video" }, () =>
    createElement(ListPage, { capabilities: only, listing, shown: { kind: "landing" } }),
  );
  expect(document.querySelector(".landing h1")?.textContent).toBe("Aula fixtures");
  expect(settled()).toBe(1);
});
