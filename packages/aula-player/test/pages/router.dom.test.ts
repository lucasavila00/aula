import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, expect, test } from "vitest";

import type { PagePath, SitePaths } from "aula-engine";
import { VIEWS } from "aula-site";
import { seriesListing, video } from "../fixtures/listing.ts";
import { type LoadedText, openPage, pageBag, shown as showSync, type TestPage } from "../fixtures/page.ts";
import { placeOf, type ScrollPlatform, siteRouter } from "../../src/pages/router.tsx";

// The routes of the site (#1281): each URL form of a site, under a base path, opened cold.

const ROOT = new URL("https://host.example/videos/");

/** The router of the site at `path` (from the host), loaded. */
async function at(path: string) {
  const router = siteRouter(
    pageBag({}, null, [], "en").capabilities,
    ROOT,
    createMemoryHistory({ initialEntries: [path] }),
  );
  await router.load();
  return router;
}

test("each URL form of a site is its place: the root, the page of a series, the player of a video and its article; index.html is its folder", async () => {
  const forms: [string, string, ReturnType<typeof placeOf>][] = [
    ["/videos/", "/videos/", { video: null, view: "video", hash: "" }],
    ["/videos/index.html", "/videos/", { video: null, view: "video", hash: "" }],
    ["/videos/intro/", "/videos/intro/", { video: "intro", view: "video", hash: "" }],
    // The page of a series of a library is the route of the player of an id: the list of the site
    // tells that it is a series (`useListPage` of library.tsx).
    ["/videos/basics/", "/videos/basics/", { video: "basics", view: "video", hash: "" }],
    ["/videos/intro/index.html", "/videos/intro/", { video: "intro", view: "video", hash: "" }],
    ["/videos/intro/article/", "/videos/intro/article/", { video: "intro", view: "article", hash: "" }],
    ["/videos/intro/article/index.html", "/videos/intro/article/", { video: "intro", view: "article", hash: "" }],
    ["/videos/caf%C3%A9/", "/videos/caf%C3%A9/", { video: "café", view: "video", hash: "" }],
    ["/videos/intro/slides/#c1p2", "/videos/intro/slides/", { video: "intro", view: "slides", hash: "c1p2" }],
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

let open: TestPage | null | undefined = null;
afterEach(() => {
  open?.root.unmount();
  open = null;
});

/** The loaded video of intro, as in side.dom.test.ts. */
const LOADED: LoadedText = {
  titles: ["Intro", "A dot appears", "Two dots"],
  paragraphs: [[], ["A dot appears.", "It moves."], ["Two dots."]],
};

const COURSE = seriesListing("Course", [
  video("intro", "Intro", ["video", "article"]),
  video("rates", "Rates", ["video"]),
]);

/** A fake window for keeping a restored scroll (`ScrollPlatform`): the page's scroll, its
 * size and its frames are the test's to move, as a browser moves them — a scroll clamped to
 * a short maximum while the document is still growing, an anchored shift after it, a drag
 * of the scrollbar, a wheel. `scrollTo` clamps as a browser does, fractionally. */
function fakePlatform() {
  const viewport = 500;
  let y = 0;
  let height = 919;
  const frames: (() => void)[] = [];
  const listeners = new Map<string, Set<(event: { target: unknown }) => void>>();
  const observers: { callback: () => void; active: boolean }[] = [];
  const area = { scrollHeight: height, scrollWidth: 1280, clientHeight: viewport };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake of the Document subset that keeping a restored scroll uses (its scrolling area's size)
  const fakeDocument = { documentElement: area, body: area } as unknown as Document;
  class FakeResizeObserver {
    readonly record = { callback: (): void => undefined, active: true };
    constructor(callback: () => void) {
      this.record.callback = callback;
      observers.push(this.record);
    }
    observe(): void {
      this.record.active = true;
    }
    disconnect(): void {
      this.record.active = false;
    }
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake of the ScrollPlatform subset that keeping a restored scroll uses (the page's scroll, its size, its frames and its observers)
  const platform = {
    get scrollY(): number {
      return y;
    },
    scrollTo: (options: { top: number }): void => {
      y = Math.min(options.top, Math.max(0, height - viewport));
    },
    addEventListener: (type: string, listener: (event: { target: unknown }) => void): void => {
      const registered = listeners.get(type) ?? new Set();
      registered.add(listener);
      listeners.set(type, registered);
    },
    removeEventListener: (type: string, listener: (event: { target: unknown }) => void): void => {
      listeners.get(type)?.delete(listener);
    },
    requestAnimationFrame: (callback: () => void): number => {
      frames.push(callback);
      return frames.length;
    },
    ResizeObserver: FakeResizeObserver,
    document: fakeDocument,
  } as unknown as ScrollPlatform;
  const dispatch = (type: string, target: unknown): void => {
    for (const listener of listeners.get(type) ?? []) listener({ target });
  };
  return {
    platform,
    document: fakeDocument,
    get y(): number {
      return y;
    },
    set y(value: number) {
      y = value;
    },
    /** Runs the queued frames (each apply reads its landing in the next frame). */
    frame(): void {
      for (const run of frames.splice(0)) run();
    },
    /** Changes the document's height without more: the layout moved, nothing has seen it yet. */
    setHeight(toHeight: number): void {
      height = toHeight;
      area.scrollHeight = toHeight;
    },
    /** Changes the document's height and delivers the resize to the observers, as a browser does. */
    resize(toHeight: number): void {
      this.setHeight(toHeight);
      for (const observer of observers) if (observer.active) observer.callback();
    },
    /** Fires a scroll event of the page (target the document) or of a box with its own scroll. */
    scroll(target: unknown): void {
      dispatch("scroll", target);
    },
    /** Fires the wheel over the page. */
    wheel(): void {
      dispatch("wheel", fakeDocument);
    },
    /** Whether a resize observer of the chase is still watching. */
    observing(): boolean {
      return observers.some((observer) => observer.active);
    },
  };
}

/** The page at the article of intro, on the fake platform, loaded as the build loads it. */
async function articleOn(fake: ReturnType<typeof fakePlatform>): Promise<TestPage> {
  const page = await openPage("intro/article/", { intro: LOADED }, undefined, [], "en", fake.platform);
  showSync(() => {
    page.page.siteTitle("Course");
    page.page.videos(COURSE);
    page.page.pick("intro");
    page.page.chapters(
      LOADED.titles.map((title, index) => ({ title, start: index })),
      LOADED.titles.length,
    );
    page.page.paragraphs(LOADED.paragraphs);
  });
  return page;
}

/** Resolves when the router next renders a place. */
function nextRendered(router: TestPage["router"]): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  const off = router.subscribe("onRendered", () => {
    off();
    resolve();
  });
  return promise;
}

/** Clicks the Views link to `href` and waits for its navigation to render. */
async function clickView(router: TestPage["router"], href: string): Promise<void> {
  const rendered = nextRendered(router);
  document
    .querySelector(`nav[aria-label="Views"] a[href="${href}"]`)
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await rendered;
}

test("Back to the article gives its scroll back in full (#1481): clamped short while the article is still arriving, exact when it lands, and corrected again when the settled layout moves the scroll", async () => {
  const fake = fakePlatform();
  open = await articleOn(fake);
  const { router } = open;
  // The reader is 354 px into the article (the document is 919 px, the viewport 500 px).
  fake.y = 354;
  await clickView(router, "/site/intro/");
  fake.y = 0;
  fake.resize(1008);
  // Back, while the article's layout is still short of its final height: the most the
  // document allows is 302 px, and the scroll is clamped there.
  fake.setHeight(802);
  const rendered = nextRendered(router);
  router.history.back();
  await rendered;
  fake.frame();
  fake.frame();
  expect(fake.y).toBe(302);
  expect(fake.observing()).toBe(true);
  // The article lands: the document grows to its final height and the target is applied in full.
  fake.resize(919);
  expect(fake.y).toBe(354);
  fake.frame();
  // The settled layout then moves the scroll on its own (the browser anchors it as content
  // above it shrinks): a scroll of the page, with a new document size, is not the reader's.
  fake.setHeight(900);
  fake.y = 301.7;
  fake.scroll(fake.document);
  expect(fake.y).toBe(354);
  fake.frame();
  fake.frame();
  // A scroll that is none of ours with the size unchanged is the reader dragging the
  // scrollbar: the chase ends and their place stands, also when the document later grows.
  fake.y = 200;
  fake.scroll(fake.document);
  expect(fake.observing()).toBe(false);
  fake.resize(1000);
  expect(fake.y).toBe(200);
});

test("Back to the article restores its scroll when the document grows in the same frame as the clamped applies, with no resize delivered after, and when the settled layout anchors the scroll while an apply is pending", async () => {
  const fake = fakePlatform();
  open = await articleOn(fake);
  const { router } = open;
  // The reader is 354 px into the article; Back lands while the document is still short
  // (748 px: the most it allows is 248 px), as in the CI trace that stranded the restore.
  fake.y = 354;
  await clickView(router, "/site/intro/");
  fake.y = 0;
  fake.setHeight(748);
  const rendered = nextRendered(router);
  router.history.back();
  await rendered;
  fake.frame();
  expect(fake.y).toBe(248);
  // The document grows to its final height in the same frame as the applies, and no
  // resize is delivered to the chase after it (the growth landed during the frame's
  // own observer pass): the apply's landing frame sees the new size and applies again.
  fake.setHeight(865);
  fake.frame();
  expect(fake.y).toBe(354);
  fake.frame();
  expect(fake.y).toBe(354);
  expect(fake.observing()).toBe(true);
  // The settled layout anchors the scroll away while an apply is pending: its scroll
  // event is ignored (it is not the reader's, and an apply is in flight), and the
  // landing frame corrects it.
  fake.y = 310;
  fake.resize(910);
  expect(fake.y).toBe(354);
  fake.y = 240;
  fake.scroll(fake.document);
  fake.frame();
  expect(fake.y).toBe(354);
  fake.frame();
  // A scroll that is none of ours with the size unchanged is the reader dragging the
  // scrollbar: the chase ends and their place stands, also when the document later grows.
  fake.y = 200;
  fake.scroll(fake.document);
  expect(fake.observing()).toBe(false);
  fake.resize(1000);
  expect(fake.y).toBe(200);
});

test("Back to the article restores a fractional scroll exactly (#1481), and a wheel ends the chase", async () => {
  const fake = fakePlatform();
  open = await articleOn(fake);
  const { router } = open;
  fake.y = 301.7;
  await clickView(router, "/site/intro/");
  fake.y = 0;
  fake.setHeight(750);
  const rendered = nextRendered(router);
  router.history.back();
  await rendered;
  fake.frame();
  fake.frame();
  expect(fake.y).toBe(250);
  fake.resize(919);
  expect(fake.y).toBe(301.7);
  fake.frame();
  fake.wheel();
  expect(fake.observing()).toBe(false);
  fake.y = 120;
  fake.resize(1000);
  expect(fake.y).toBe(120);
});

test("a reload of the entry being restored (#1481) does not overwrite its scroll with the clamped transient", async () => {
  const fake = fakePlatform();
  open = await articleOn(fake);
  const { router } = open;
  fake.y = 354;
  await clickView(router, "/site/intro/");
  fake.y = 0;
  fake.setHeight(802);
  let rendered = nextRendered(router);
  router.history.back();
  await rendered;
  fake.frame();
  fake.frame();
  expect(fake.y).toBe(302);
  // The route reloads (as a change of the site's files makes it reload in `aula web`) while
  // the scroll is still clamped short: the target the new chase restores is still 354.
  rendered = nextRendered(router);
  void router.invalidate();
  await rendered;
  fake.frame();
  fake.frame();
  expect(fake.y).toBe(302);
  fake.resize(919);
  expect(fake.y).toBe(354);
});

/** A page of a site at `href` from its root, as the engine's `sitePaths` makes it. */
const pagePath = (href: string, file: string, root: string): PagePath => ({ href, file, root });

test("each page of the app on a site (the site paths that aula site writes) shows its video and its view, the page of a series its id; a path below a view is not found", async () => {
  const videos = [video("intro", "Intro", ["video", "article"]), video("rates", "Rates", ["video"])];
  // The paths of the site of a library with the series `basics` and these videos, as the engine
  // makes them (`site.sitePaths`).
  const paths: SitePaths = {
    bundle: "bundle-ab.json",
    series: [{ id: "basics", page: pagePath("basics/", "basics/index.html", "../") }],
    videos: [
      {
        id: "intro",
        views: [
          pagePath("intro/", "intro/index.html", "../"),
          pagePath("intro/article/", "intro/article/index.html", "../../"),
        ],
        markdown: pagePath("intro/index.md", "intro/index.md", "../"),
      },
      { id: "rates", views: [pagePath("rates/", "rates/index.html", "../")] },
    ],
    hosted: [],
  };
  const pages = [
    { path: "", video: null, view: "video" },
    ...paths.series.map((one) => ({ path: one.page.href, video: one.id, view: "video" })),
    ...paths.videos.flatMap((one) => {
      const views = videos.find((listed) => listed.id === one.id)?.views ?? [];
      return one.views.map((page, index) => ({ path: page.href, video: one.id, view: views[index] }));
    }),
  ];
  expect(pages.map((page) => page.path)).toEqual(["", "basics/", "intro/", "intro/article/", "rates/"]);
  for (const page of pages) {
    const router = await at(`${ROOT.pathname}${page.path}`);
    // The page of a series has no video: its route has its id.
    expect([page.path, placeOf(router)]).toEqual([page.path, { video: page.video, view: page.view, hash: "" }]);
  }
  for (const one of videos)
    for (const view of VIEWS) {
      const router = await at(`${ROOT.pathname}${one.id}/${view.path}x/`);
      expect(() => placeOf(router)).toThrow(/no view/);
    }
});
