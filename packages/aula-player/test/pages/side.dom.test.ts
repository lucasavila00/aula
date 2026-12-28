import { afterEach, expect, test, vi } from "vitest";

import type { Listing, SiteListVideo } from "aula-engine";
import { playlistListing, video } from "../fixtures/listing.ts";
import { type LoadedText, openPage, showSync, type TestPage } from "../fixtures/page.ts";
import { appRouter } from "../../src/pages/router.tsx";
import { AULA_URL } from "../../src/markup.ts";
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

/** The text of intro as Markdown, as the build makes it. */
const MARKDOWN = "# Intro\n\n## 1. A dot appears\n\nA dot appears.\n\nIt moves.\n\n## 2. Two dots\n\nTwo dots.\n";

const VIDEOS: SiteListVideo[] = [video("intro", "Intro"), video("rates", "Rates", { chapters: 1 })];

/** A site of one playlist "Course" with the two videos. */
const COURSE = playlistListing("Course", VIDEOS);

/** The list of the page of a host: intro alone. */
const ROOT_VIDEO: Listing = { ...playlistListing("Intro", [VIDEOS[0] ?? video("intro", "Intro")]), pages: false };

/** The page at the article of intro, with the list of videos, intro chosen and loaded (its
 * timeline and its paragraphs, as the build gives them). */
async function article(): Promise<TestPage> {
  const page = await openPage("intro/article/", { intro: LOADED }, undefined, [], "en");
  showSync(() => {
    page.page.videos(COURSE);
    page.page.pick("intro");
    page.page.chapters(
      LOADED.titles.map((title, at) => ({ title, start: at })),
      LOADED.titles.length,
    );
    page.page.article(LOADED.paragraphs, MARKDOWN);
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
  rows.map((row) => {
    const url = row[1] == null ? null : new URL(row[1], at);
    return [row[0], url == null ? null : url.href.slice(url.origin.length), row[2]];
  });

/** The parts of the side column that a person reads from the top, in their order. */
const sideOrder = (): string[] => {
  const parts = ["up-link", "video-title", "views", "error", "tabs", "panel"];
  return [...document.querySelectorAll(parts.map((part) => `.side .${part}`).join(","))].map(
    (one) => parts.find((part) => one.classList.contains(part)) ?? "",
  );
};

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
  expect(open.stilled).toEqual(["intro/0.0", "intro/0.1", "intro/1.0"]);
});

test("the notice of the video (#1319, #1345) is in the title block, under the title, and at the top of the article, before its first heading, on the screen and in a print; a video with none has no such line", async () => {
  open = await article();
  expect(document.querySelectorAll(".notice")).toHaveLength(0);
  showSync(() => {
    open?.page.notice("Confidential — do not share");
  });
  const block = document.querySelector(".side .title-block");
  expect(block?.querySelector(".notice")?.textContent).toBe("Confidential — do not share");
  expect(block?.querySelector(".notice")?.previousElementSibling).toBe(block?.querySelector(".video-title"));
  // The article notice (#1345): the first element of the article, before the h1. It shows on the
  // screen, and a print (which leaves the side column out) shows it once, at the top.
  const top = document.querySelector("main article .notice");
  expect(top?.textContent).toBe("Confidential — do not share");
  expect(top?.nextElementSibling?.id).toBe("c0");
  showSync(() => {
    open?.page.notice(null);
  });
  expect(document.querySelectorAll(".notice")).toHaveLength(0);
});

test("the side column order (#1393): the link up to the playlist, the title, the views, the errors, then the tab bar and the panels", async () => {
  open = await openPage("intro/", { intro: LOADED }, undefined, [], "en");
  showSync(() => {
    open?.page.videos(COURSE);
    open?.page.pick("intro");
    open?.page.chapters(
      LOADED.titles.map((title, at) => ({ title, start: at })),
      LOADED.titles.length,
    );
  });
  const parts = ["up-link", "video-title", "views", "error", "tabs", "panel", "panel"];
  expect(sideOrder()).toEqual(parts);
  // The site is one playlist, so its page is the root of the site.
  expect(links(".side .up-link")).toEqual([["Course", "/site/", null]]);
  expect(document.querySelector(".side .video-title")?.textContent).toBe("Intro");
  // The errors keep their place, after the title block, when one shows.
  open.page.clipUrls(() => Promise.resolve({ _tag: "Left", left: new Error("HTTP 404") }));
  open.page.add(
    1,
    { scene: 1, width: 854, height: 480, background: "#000000" },
    { outlines: new Int32Array(), blocks: [] },
    [
      {
        kind: "video",
        path: "clips/a.mp4",
        file: "ab.mp4",
        start: { sample: 0, seconds: 0 },
        end: { sample: 48_000, seconds: 1 },
      },
    ],
  );
  await vi.waitFor(() => {
    expect(document.querySelector<HTMLElement>(".side .error")?.hidden).toBe(false);
  });
  expect(document.querySelector(".side .error")?.textContent).toContain("clips/a.mp4");
  expect(sideOrder()).toEqual(parts);
});

test("opened at the root with no `<base>`, a move to the article in the app keeps each link of the switch resolving to its page", async () => {
  open = await openPage("", { intro: LOADED }, undefined, [], "en");
  const { router } = open;
  showSync(() => {
    open?.page.videos(ROOT_VIDEO);
    open?.page.pick("intro");
    open?.page.chapters(
      LOADED.titles.map((title, at) => ({ title, start: at })),
      LOADED.titles.length,
    );
    open?.page.article(LOADED.paragraphs, MARKDOWN);
  });
  // A click on the Article segment; it resolves when React shows the new place.
  const segment = document.querySelector<HTMLElement>('.views a[href="/site/intro/article/"]');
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
  expect(resolvedLinks(links(".title-block .views a"), at)).toEqual([
    ["Video", "/site/intro/", null],
    ["Article", "/site/intro/article/", "page"],
    ["Slides", "/site/intro/slides/", null],
  ]);
});

test("the page of a video on aula-cloud has no way out of its folder in each of its views", async () => {
  const only: Listing = { ...playlistListing("Intro", [video("intro", "Intro")]), pages: false };
  for (const path of ["intro/", "intro/article/", "intro/slides/"]) {
    open?.root.unmount();
    open = await openPage(path, { intro: LOADED }, undefined, [], "en");
    showSync(() => {
      open?.page.videos(only);
      open?.page.pick("intro");
      open?.page.article(LOADED.paragraphs, MARKDOWN);
    });
    expect(document.querySelector(".side .video-title")?.textContent).toBe("Intro");
    expect(document.querySelectorAll(".up-link")).toHaveLength(0);
    const hrefs = [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
    // The mark of aula in the controls opens the website of aula.
    expect(hrefs).toEqual([AULA_URL, "/site/intro/", "/site/intro/article/", "/site/intro/slides/"]);
  }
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
    { video: "rates", view: "video" },
    { video: "intro", view: "article" },
    { video: "rates", view: "video" },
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
  center: "controls",
  caption,
  waiting: false,
  loading: false,
  wait: null,
  chapter,
  ready: [{ start: 0, end: duration }],
  readyEnd: duration,
  making: null,
});

test("the Chapters panel scrolls itself to the current chapter (useReveal, #1554), and does not while the Transcript tab shows", async () => {
  open = await openPage("intro/", {}, undefined, [], "en");
  const { page } = open;
  showSync(() => {
    page.chapters(
      Array.from({ length: 10 }, (_, index) => ({ title: `Chapter ${String(index)}`, start: index * 10 })),
      100,
    );
  });
  const panel = element("#panel-chapters");
  layout(panel, [...panel.querySelectorAll<HTMLElement>("li > button")]);
  showSync(() => {
    page.render(at(65, 100, 6, null));
  });
  // Row 6 is at 300..350 in a box of 100: the box scrolls to have it in its middle.
  expect(panel.scrollTop).toBe(275);
  showSync(() => {
    page.render(at(15, 100, 1, null));
  });
  expect(panel.scrollTop).toBe(25);
  showSync(() => {
    element('[data-tab="transcript"]').click();
  });
  showSync(() => {
    page.render(at(85, 100, 8, null));
  });
  expect(panel.scrollTop).toBe(25);
  // The tab selected again: the panel shows the current chapter at once.
  showSync(() => {
    element('[data-tab="chapters"]').click();
  });
  expect(panel.scrollTop).toBe(375);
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
    shape: new Int32Array(),
    words: [{ text: `Block ${String(index)}.`, start: time(index * 10) }],
  }));
  showSync(() => {
    page.chapters([{ title: "Title", start: 0 }], 80);
    page.transcript([
      {
        title: "Title",
        start: 0,
        blocks,
      },
    ]);
  });
  const panel = element("#panel-transcript");
  layout(panel, [...panel.querySelectorAll<HTMLElement>("p.cue")]);
  // The panel is hidden: the block changes, but it does not scroll.
  showSync(() => {
    page.render(at(51, 80, 0, { chapter: 0, block: 5, word: 0 }));
  });
  expect(panel.scrollTop).toBe(0);
  showSync(() => {
    element('[data-tab="transcript"]').click();
  });
  expect(panel.scrollTop).toBe(225);
  showSync(() => {
    page.render(at(71, 80, 0, { chapter: 0, block: 7, word: 0 }));
  });
  expect(panel.scrollTop).toBe(325);
});
