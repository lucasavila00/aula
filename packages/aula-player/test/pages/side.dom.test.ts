import { afterEach, expect, test, vi } from "vitest";

import type { Video } from "aula-site";
import { type LoadedText, openPage, shown, type TestPage } from "../fixtures/page.ts";
import { appRouter } from "../../src/pages/router.ts";
import type { Moment } from "../../src/player.ts";

// The React part of the page (#1281) in each view: the side column, the same components in the
// player and in the article, and the article itself.

let open: TestPage | null | undefined = null;
afterEach(() => {
  open?.root.unmount();
  open = null;
});

/** The loaded video of intro (#1283): its timeline titles (the title card first) and the text
 * of each paragraph of each chapter, by chapter index. */
const LOADED: LoadedText = {
  titles: ["Intro", "A dot appears", "Two dots"],
  paragraphs: [[], ["A dot appears.", "It moves."], ["Two dots."]],
};

const VIDEOS: Video[] = [
  { id: "intro", title: "Intro", sections: [], views: ["video", "article"] },
  { id: "rates", title: "Rates", sections: [], views: ["video"] },
];

/** The page at the article of intro, with the list of videos, intro chosen and loaded (its
 * timeline and its paragraphs, as the build gives them). */
async function article(): Promise<TestPage> {
  const page = await openPage("intro/article/", { intro: LOADED }, undefined, [], "en");
  shown(() => {
    page.page.siteTitle("Course");
    page.page.videos(VIDEOS);
    page.page.pick("intro");
    page.page.chapters(
      LOADED.titles.map((title, at) => ({ title, start: at })),
      LOADED.titles.length,
    );
    page.page.paragraphs(LOADED.paragraphs);
  });
  return page;
}

/** The text and the URL of each link of `root` that matches `selector`, and its mark. */
const links = (selector: string): (string | null | undefined)[][] =>
  [...document.querySelectorAll(selector)].map((a) => [
    a.textContent,
    a.getAttribute("href"),
    a.getAttribute("aria-current"),
  ]);

/** `rows` (from `links`) with each href resolved against `at`, the URL of the page: a link is
 * right when the URL it lands on is, from whatever route the page shows. */
const resolvedLinks = (rows: (string | null | undefined)[][], at: string): (string | null | undefined)[][] =>
  rows.map((row) => [row[0], row[1] == null ? null : new URL(row[1], at).pathname, row[2]]);

/** The first class of each child of the side column, in their order. */
const sideOrder = (): string[] =>
  [...(document.querySelector("main > .side")?.children ?? [])].map((child) => child.className.split(" ")[0] ?? "");

test("the article waits for the loaded video (#1283): no text, and the splash stays, until its timeline and its paragraphs come; then it shows and the splash ends", async () => {
  open = await openPage("intro/article/", { intro: LOADED }, undefined, [], "en");
  shown(() => {
    open?.page.siteTitle("Course");
    open?.page.videos(VIDEOS);
    open?.page.pick("intro");
  });
  expect(document.querySelector("main article")).toBeNull();
  expect(open.settled()).toBe(0);
  // The timeline alone is not the loaded video: its paragraphs come with it, from the same state.
  shown(() => {
    open?.page.chapters(
      LOADED.titles.map((title, at) => ({ title, start: at })),
      LOADED.titles.length,
    );
  });
  expect(document.querySelector("main article")).toBeNull();
  expect(open.settled()).toBe(0);
  shown(() => {
    open?.page.paragraphs(LOADED.paragraphs);
  });
  expect(document.querySelector("main article h1")?.textContent).toBe("Intro");
  await vi.waitFor(() => {
    expect(open?.settled()).toBeGreaterThan(0);
  });
});

test("the article: the title of the video is its one h1, each chapter a section with its numbered h2 and a paragraph for each paragraph, with the ids of the sections; and the splash ends", async () => {
  open = await article();
  expect(document.querySelector("main")?.dataset["view"]).toBe("article");
  const view = document.querySelector("main article");
  expect([...(view?.querySelectorAll("h1") ?? [])].map((h) => [h.id, h.textContent])).toEqual([["c0", "Intro"]]);
  expect([...document.querySelectorAll("h1")]).toHaveLength(1);
  expect([...(view?.querySelectorAll("section") ?? [])].map((s) => s.getAttribute("aria-labelledby"))).toEqual([
    "c1",
    "c2",
  ]);
  expect([...(view?.querySelectorAll("h2") ?? [])].map((h) => [h.id, h.textContent])).toEqual([
    ["c1", "1. A dot appears"],
    ["c2", "2. Two dots"],
  ]);
  expect([...(view?.querySelectorAll("p") ?? [])].map((p) => [p.parentElement?.id, p.id, p.textContent])).toEqual([
    ["c1p1", "", "A dot appears."],
    ["c1p2", "", "It moves."],
    ["c2p1", "", "Two dots."],
  ]);
  // No sources, no Next link and no play links.
  expect(view?.querySelectorAll("a, button, pre")).toHaveLength(0);
  await vi.waitFor(() => {
    expect(open?.settled()).toBeGreaterThan(0);
  });
});

test("the still of each paragraph (#1265): below its text, in the element of its id; each chapter is asked for one time, in the order of the page, and its picture comes with the notes of its show rows as its alt text", async () => {
  open = await article();
  const paragraphs = [...document.querySelectorAll("main article section > div[id]")];
  expect(paragraphs.map((one) => [one.id, ...[...one.children].map((child) => child.tagName)])).toEqual([
    ["c1p1", "P", "FIGURE"],
    ["c1p2", "P", "FIGURE"],
    ["c2p1", "P", "FIGURE"],
  ]);
  await vi.waitFor(() => {
    expect(document.querySelectorAll("main article figure img")).toHaveLength(3);
  });
  expect(paragraphs.map((one) => one.querySelector("figure img")?.getAttribute("alt"))).toEqual([
    "notes of 0.0",
    "notes of 0.1",
    "notes of 1.0",
  ]);
  expect(paragraphs.every((one) => one.querySelector("img")?.getAttribute("src")?.startsWith("still:"))).toBe(true);
  expect(open.stilled).toEqual(["intro/0", "intro/1"]);
});

test("the notice of the video (#1319, #1345) is in the title block, under the title, and as a bordered box at the top of the article, before its first heading, on the screen and in a print; a video with none has no such line", async () => {
  open = await article();
  expect(document.querySelectorAll(".notice")).toHaveLength(0);
  shown(() => {
    open?.page.notice("Confidential — do not share");
  });
  const block = document.querySelector(".side .title-block");
  expect([...(block?.children ?? [])].map((child) => child.className.split(" ")[0])).toEqual([
    "video-title",
    "notice",
    "views",
  ]);
  expect(block?.querySelector(".notice")?.textContent).toBe("Confidential — do not share");
  // The article notice (#1345): the first element of the article, before the h1, in the same
  // text style as the notice of the title block (`text-note`, `text-page-fg-2`), as a bordered
  // box across the article column. It has no `hidden`/`print:block`: it shows on the screen,
  // and a print (which leaves the side column out) shows it once, at the top.
  const top = document.querySelector("main article")?.firstElementChild;
  expect(top?.textContent).toBe("Confidential — do not share");
  expect(top?.nextElementSibling?.id).toBe("c0");
  for (const name of ["w-full", "rounded-l", "border", "border-page-line", "text-note", "text-page-fg-2"])
    expect(top?.classList.contains(name)).toBe(true);
  for (const name of ["hidden", "print:block"]) expect(top?.classList.contains(name)).toBe(false);
  const sideNotice = block?.querySelector(".notice");
  for (const name of ["text-note", "text-page-fg-2"]) expect(sideNotice?.classList.contains(name)).toBe(true);
  shown(() => {
    open?.page.notice(null);
  });
  expect(document.querySelectorAll(".notice")).toHaveLength(0);
});

test("the side column of the article: the title as a p, the switch with Article open and MD, the playlist box, and the chapters as links to their sections", async () => {
  open = await article();
  const side = document.querySelector("main > .side");
  // The order of the side column (#1393): the playlist box first, then the title block, the
  // errors, then the list of the chapters of the article.
  expect([...(side?.children ?? [])].map((child) => child.className.split(" ")[0])).toEqual([
    "playlist",
    "title-block",
    "error",
    "article-chapters",
  ]);
  expect(side?.querySelector(".title-block > p.video-title")?.textContent).toBe("1. Intro");
  expect(
    resolvedLinks(links('.title-block nav[aria-label="Views"] a'), "https://host.example/site/intro/article/"),
  ).toEqual([
    ["Video", "/site/intro/", null],
    ["Article", "/site/intro/article/", "page"],
    ["MD", "/site/intro/index.md", null],
  ]);
  expect(side?.querySelector(".playlist .series-name")?.textContent).toBe("Course");
  expect(side?.querySelector(".playlist .video-meta")?.textContent).toBe("Video 1 of 2");
  // No tabs: the list of the chapters of the article, the title card first as "0.".
  expect(side?.querySelector("[role=tablist]")).toBeNull();
  expect(
    [...document.querySelectorAll('ol.chapters[aria-label="Chapters"] a.row')].map((a) => [
      a.getAttribute("href"),
      a.getAttribute("aria-label"),
      a.querySelector(".lead")?.textContent,
    ]),
  ).toEqual([
    ["/site/intro/article/#c0", "0. Intro", "0."],
    ["/site/intro/article/#c1", "1. A dot appears", "1."],
    ["/site/intro/article/#c2", "2. Two dots", "2."],
  ]);
  // In the list of videos, a row is a link to the same view of its video, else to its player; the
  // row of this page is current.
  expect(links('ol[aria-label="Videos"] a.row')).toEqual([
    ["1.Introintro", "/site/intro/article/", "page"],
    ["2.Ratesrates", "/site/rates/", null],
  ]);
  // No section in the URL: no chapter row is current.
  expect(document.querySelectorAll("ol.chapters [aria-current]")).toHaveLength(0);
});

test("the side column order (#1393): the playlist box first, then the title block, the errors, then the tab bar and the panel", async () => {
  open = await openPage("intro/", { intro: LOADED }, undefined, [], "en");
  shown(() => {
    open?.page.siteTitle("Course");
    open?.page.videos(VIDEOS);
    open?.page.pick("intro");
    open?.page.chapters(
      LOADED.titles.map((title, at) => ({ title, start: at })),
      LOADED.titles.length,
    );
  });
  const parts = ["playlist", "title-block", "error", "tabs", "panel", "panel"];
  expect(sideOrder()).toEqual(parts);
  expect(document.querySelector(".side .playlist .series-name")?.textContent).toBe("Course");
  expect(document.querySelector(".side .title-block > h1.video-title")?.textContent).toBe("1. Intro");
  // The errors keep their place, after the title block, when one shows.
  shown(() => {
    open?.page.fail("Something failed", []);
  });
  expect(document.querySelector<HTMLElement>(".side .error")?.hidden).toBe(false);
  expect(document.querySelector(".side .error")?.textContent).toContain("Something failed");
  expect(sideOrder()).toEqual(parts);
});

test("at the site root, the player of the first video shows, and its Video segment is the current one: it links to the root", async () => {
  open = await openPage("", {}, undefined, [], "en");
  shown(() => {
    open?.page.siteTitle("Course");
    open?.page.videos(VIDEOS);
    open?.page.pick("intro");
  });
  expect(resolvedLinks(links('.title-block nav[aria-label="Views"] a'), "https://host.example/site/")).toEqual([
    ["Video", "/site/", "page"],
    ["Article", "/site/intro/article/", null],
    ["MD", "/site/intro/index.md", null],
  ]);
  expect(document.querySelector(".title-block > h1.video-title")?.textContent).toBe("1. Intro");
});

test("opened at the root with no `<base>`, a move to the article in the app keeps each link of the switch resolving to its page (the MD one to its file)", async () => {
  open = await openPage("", { intro: LOADED }, undefined, [], "en");
  const { router } = open;
  shown(() => {
    open?.page.siteTitle("Course");
    open?.page.videos(VIDEOS);
    open?.page.pick("intro");
    open?.page.chapters(
      LOADED.titles.map((title, at) => ({ title, start: at })),
      LOADED.titles.length,
    );
    open?.page.paragraphs(LOADED.paragraphs);
  });
  // A click on the Article segment; it resolves when React shows the new place.
  const segment = document.querySelector<HTMLElement>('nav[aria-label="Views"] a[href="/site/intro/article/"]');
  if (!segment) throw new Error("the page has no Article segment");
  const { promise, resolve } = Promise.withResolvers<void>();
  const off = router.subscribe("onRendered", () => {
    off();
    resolve();
  });
  segment.click();
  await promise;
  expect(router.history.location.pathname).toBe("/site/intro/article/");
  // The URL in the history is the article's, and the page never loaded again: each href
  // resolved against it lands on its own page or file, none doubled below the article.
  const at = `https://host.example${router.history.location.pathname}`;
  expect(resolvedLinks(links('.title-block nav[aria-label="Views"] a'), at)).toEqual([
    ["Video", "/site/intro/", null],
    ["Article", "/site/intro/article/", "page"],
    ["MD", "/site/intro/index.md", null],
  ]);
});

test("a click on a link of the side column moves in the app: a chapter to its section, then the switch to the player", async () => {
  open = await article();
  const { router } = open;
  /** The URL in the history of the browser. */
  const url = (): string[] => [router.history.location.pathname, router.history.location.hash];
  /** A click on `selector`; it resolves when React shows the new place. */
  const click = async (selector: string): Promise<void> => {
    const link = document.querySelector<HTMLElement>(selector);
    if (!link) throw new Error(`the page has no ${selector}`);
    const { promise, resolve } = Promise.withResolvers<void>();
    const off = router.subscribe("onRendered", () => {
      off();
      resolve();
    });
    link.click();
    await promise;
  };
  await click('ol.chapters a[href="/site/intro/article/#c2"]');
  expect(url()).toEqual(["/site/intro/article/", "#c2"]);
  // The row of that section is current, and the Article segment stays current.
  expect(links("ol.chapters a[aria-current]")).toEqual([["2.Two dots", "/site/intro/article/#c2", "page"]]);
  expect(links('nav[aria-label="Views"] a[aria-current]')).toEqual([["Article", "/site/intro/article/", "page"]]);
  await click('nav[aria-label="Views"] a[href="/site/intro/"]');
  expect(url()).toEqual(["/site/intro/", ""]);
  expect(router.history.length).toBe(3);
  // The player view: the tabs, and the title as the h1.
  expect(document.querySelector("[role=tablist]")).not.toBeNull();
  expect(document.querySelector(".title-block > h1.video-title")?.textContent).toBe("1. Intro");
  expect(document.querySelector("main article")).toBeNull();
  expect(document.querySelector("main")?.dataset["view"]).toBe("video");
  // A click with a modifier is the browser's: it opens a tab, and the page does not move.
  const segment = document.querySelector<HTMLElement>('nav[aria-label="Views"] a[href="/site/intro/article/"]');
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
  segment?.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
  expect(url()).toEqual(["/site/intro/", ""]);
});

test("the app puts the URL of a player in the history one time, and hears each move: a link, back and forward", async () => {
  open = await article();
  const { router } = open;
  const app = appRouter(router);
  const heard: unknown[] = [];
  app.changed(() => heard.push(app.current()));
  /** Resolves when React shows the next place. */
  const next = (): Promise<void> => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const off = router.subscribe("onRendered", () => {
      off();
      resolve();
    });
    return promise;
  };
  let moved = next();
  app.push("rates");
  await moved;
  // The page is at it: no second entry.
  app.push("rates");
  expect(router.history.location.pathname).toBe("/site/rates/");
  expect(router.history.length).toBe(2);
  moved = next();
  router.history.back();
  await moved;
  moved = next();
  router.history.forward();
  await moved;
  expect(heard).toEqual([
    { video: "rates", view: "video", hash: "" },
    { video: "intro", view: "article", hash: "" },
    { video: "rates", view: "video", hash: "" },
  ]);
});

/** Gives the box `box` a layout, as happy-dom has none: 100 px high with its own scroll, its rows
 * `rows` 50 px each, one under the other from its top, moved by its `scrollTop`. */
const layout = (box: HTMLElement, rows: readonly HTMLElement[]): void => {
  Object.defineProperty(box, "clientHeight", { configurable: true, value: 100 });
  Object.defineProperty(box, "scrollHeight", { configurable: true, value: rows.length * 50 });
  Object.defineProperty(box, "getBoundingClientRect", {
    configurable: true,
    value: () => DOMRect.fromRect({ x: 0, y: 0, width: 300, height: 100 }),
  });
  for (const [index, row] of rows.entries()) {
    Object.defineProperty(row, "getBoundingClientRect", {
      configurable: true,
      value: () => DOMRect.fromRect({ x: 0, y: index * 50 - box.scrollTop, width: 300, height: 50 }),
    });
  }
};

/** An element of the page; a missing one fails the test. */
const element = (selector: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`the page has no ${selector}`);
  return found;
};

/** The time of video second `seconds`. */
const time = (seconds: number) => ({ sample: seconds, seconds });

/** The moment of the player at `now` seconds of a video of `duration`, playing, at `chapter`,
 * with the caption `caption`. */
const at = (now: number, duration: number, chapter: number, caption: Moment["caption"]): Moment => ({
  now,
  duration,
  playback: "playing",
  caption,
  waiting: false,
  loading: false,
  wait: null,
  error: null,
  chapter,
  ready: [{ start: 0, end: duration }],
  readyEnd: duration,
  making: null,
});

test("the Chapters panel scrolls itself to the current chapter (useReveal, #1554), and does not while the Transcript tab shows", async () => {
  open = await openPage("intro/", {}, undefined, [], "en");
  const { page } = open;
  shown(() => {
    page.chapters(
      Array.from({ length: 10 }, (_, index) => ({ title: `Chapter ${String(index)}`, start: index * 10 })),
      100,
    );
  });
  const panel = element("#panel-chapters");
  layout(panel, [...panel.querySelectorAll<HTMLElement>("li > button")]);
  shown(() => {
    page.render(at(65, 100, 6, null));
  });
  // Row 6 is at 300..350 in a box of 100: the box scrolls to show its bottom.
  expect(panel.scrollTop).toBe(250);
  shown(() => {
    page.render(at(15, 100, 1, null));
  });
  expect(panel.scrollTop).toBe(50);
  shown(() => {
    element('[data-tab="transcript"]').click();
  });
  shown(() => {
    page.render(at(85, 100, 8, null));
  });
  expect(panel.scrollTop).toBe(50);
  // The tab selected again: the panel shows the current chapter at once.
  shown(() => {
    element('[data-tab="chapters"]').click();
  });
  expect(panel.scrollTop).toBe(350);
});

test("the Transcript panel follows the block at the position (useReveal, #1554), and shows it at once when its tab is selected", async () => {
  open = await openPage("intro/", {}, undefined, [], "en");
  const { page } = open;
  const blocks = Array.from({ length: 8 }, (_, index) => ({
    start: time(index * 10),
    end: time(index * 10 + 5),
    from: index * 600,
    to: index * 600 + 300,
    lines: [`Block ${String(index)}.`],
    words: [{ text: `Block ${String(index)}.`, start: time(index * 10) }],
  }));
  shown(() => {
    page.chapters([{ title: "Title", start: 0 }], 80);
    page.transcript([
      {
        title: "Title",
        start: 0,
        blocks,
        timed: true,
      },
    ]);
  });
  const panel = element("#panel-transcript");
  layout(panel, [...panel.querySelectorAll<HTMLElement>("p.cue")]);
  // The panel is hidden: the block changes, but it does not scroll.
  shown(() => {
    page.render(at(51, 80, 0, { chapter: 0, block: 5, word: 0 }));
  });
  expect(panel.scrollTop).toBe(0);
  shown(() => {
    element('[data-tab="transcript"]').click();
  });
  expect(panel.scrollTop).toBe(200);
  shown(() => {
    page.render(at(71, 80, 0, { chapter: 0, block: 7, word: 0 }));
  });
  expect(panel.scrollTop).toBe(300);
});

test("the list of the playlist box opens on the chosen video (useReveal, #1554)", async () => {
  open = await openPage("intro/", {}, undefined, [], "en");
  const { page } = open;
  const many: Video[] = Array.from({ length: 8 }, (_, index) => ({
    id: `video-${String(index)}`,
    title: `Video ${String(index)}`,
    sections: [],
    views: ["video"],
  }));
  shown(() => {
    page.videos(many);
    page.pick("video-5");
  });
  const list = element("#panel-videos");
  layout(list, [...list.querySelectorAll<HTMLElement>("li > button")]);
  expect(list.scrollTop).toBe(0);
  shown(() => {
    element(".side .series").click();
  });
  expect(list.scrollTop).toBe(200);
  expect(document.activeElement?.getAttribute("data-id")).toBe("video-5");
});
