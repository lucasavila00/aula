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

import type { Shell } from "../../src/shell.ts";

import { type ArticleShell, Article } from "../../src/pages/article.tsx";
import { ListPage, type ListPageShell } from "../../src/pages/library.tsx";
import { Side, type SideColumnShell } from "../../src/pages/side.tsx";
import { Slides, type SlidesViewShell } from "../../src/pages/slides.tsx";
import type { ViewData } from "../../src/pages/router.tsx";
import { library, series, seriesListing, video } from "../fixtures/listing.ts";
import { pageShell, shown } from "../fixtures/page.ts";

// Each page component renders with a shell that has only the parts that it declares: no context,
// and no other part of the page. The shell of the page (`pageShell`) gives the parts; each test picks
// the ones of its component. A route of the test gives the URL that the component reads (its video
// and the data of its view).

const LOADED = {
  titles: ["Intro", "A dot appears", "Two dots"],
  paragraphs: [[], ["A dot appears.", "It moves."], ["Two dots."]],
};

const COURSE = seriesListing("Course", [video("intro", "Intro", ["video", "article", "slides"])]);

/** A page with the loaded video intro of `COURSE`. */
function loadedPage() {
  const bag = pageShell({ intro: LOADED }, null, [], "en");
  shown(() => {
    bag.page.videos(COURSE);
    bag.page.pick("intro");
    bag.page.chapters(
      LOADED.titles.map((title, at) => ({ title, start: at })),
      LOADED.titles.length,
    );
    bag.page.article(LOADED.paragraphs, "");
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

test("the side column renders with only side, slides, ui, strings, cloud and playback", async () => {
  const { shell } = loadedPage();
  const only: Pick<Shell, SideColumnShell> = {
    side: shell.side,
    slides: shell.slides,
    ui: shell.ui,
    strings: shell.strings,
    cloud: shell.cloud,
    playback: shell.playback,
  };
  using _ = await renderAt("/intro/video/", { view: "video" }, () => createElement(Side, { shell: only }));
  expect(document.querySelector(".side .video-title")?.textContent).toBe("Intro");
});

test("the article renders with only side, stills, splash and ui", async () => {
  const { shell, settled } = loadedPage();
  const only: Pick<Shell, ArticleShell> = {
    side: shell.side,
    stills: shell.stills,
    splash: shell.splash,
    ui: shell.ui,
  };
  using _ = await renderAt("/intro/article/", { view: "article" }, () => createElement(Article, { shell: only }));
  expect(document.querySelector("article h1")?.textContent).toBe("Intro");
  expect(settled()).toBe(1);
});

test("the slides render with only side, slides and strings", async () => {
  const { shell } = loadedPage();
  const only: Pick<Shell, SlidesViewShell> = {
    side: shell.side,
    slides: shell.slides,
    strings: shell.strings,
  };
  using _ = await renderAt("/intro/slides/", { view: "slides" }, () => createElement(Slides, { shell: only }));
  expect(document.querySelector("section.slides")?.getAttribute("aria-label")).toBe("Slides");
});

test("the page of the list renders with only strings, playback, stills and splash", async () => {
  const { shell, settled } = pageShell({}, null, [], "en");
  const only: Pick<Shell, ListPageShell> = {
    strings: shell.strings,
    playback: shell.playback,
    stills: shell.stills,
    splash: shell.splash,
  };
  const listing = library("Aula fixtures", [series("basics", "Basics", [video("first", "First", ["video"])])]);
  using _ = await renderAt("/basics/video/", { view: "video" }, () =>
    createElement(ListPage, { shell: only, listing, shown: { kind: "landing" } }),
  );
  expect(document.querySelector(".landing h1")?.textContent).toBe("Aula fixtures");
  expect(settled()).toBe(1);
});
