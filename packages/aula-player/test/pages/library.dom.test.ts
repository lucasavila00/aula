import { afterEach, expect, test, vi } from "vitest";

import type { Listing } from "aula-site";
import { library, series, seriesListing, video } from "../fixtures/listing.ts";
import { openPage, shown, type TestPage } from "../fixtures/page.ts";

// The pages of the list (#1642): the landing page of a library, the page of a series, and the
// link "All videos" of the side column.

let open: TestPage | null | undefined = null;
afterEach(() => {
  open?.root.unmount();
  open = null;
});

/** A library of two series: Basics (first, short) and Embeds (clip). */
const LIBRARY = library(
  "Aula fixtures",
  [
    series(
      "basics",
      "Basics",
      [
        video("first", "First", ["video"], { chapters: 3, description: "The text of the first video." }),
        video("short", "Short", ["video"], { chapters: 1 }),
      ],
      "The first steps.",
    ),
    series("embeds", "Embeds", [video("clip", "Clip", ["video"])]),
  ],
  "Small videos that the tests use.",
);

/** The page at `path` with the list `listing`, as the app gives it: on a page of the list, the
 * workspace shows the list view (`main` has `data-view="list"`). */
async function listed(path: string, listing: Listing, view?: "list" | null | undefined): Promise<TestPage> {
  const page = await openPage(path, {}, undefined, [], "en");
  shown(() => {
    page.page.siteTitle(listing.title);
    page.page.videos(listing);
    if (view != null) page.page.showView(view);
  });
  return page;
}

/** The text of each element of the page that matches `selector`. */
const texts = (selector: string, root: ParentNode | null | undefined): (string | null | undefined)[] =>
  [...(root ?? document).querySelectorAll(selector)].map((one) => one.textContent);

/** An element of the page; a missing one fails the test. */
const element = (selector: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`the page has no ${selector}`);
  return found;
};

test("the landing page of a library: its title, its description, Play the first video with the counts, then a row for each series with its cards; no player, no side column", async () => {
  open = await listed("", LIBRARY, "list");
  expect(document.querySelector("main")?.dataset["view"]).toBe("list");
  expect(document.querySelector("main > .side")).toBeNull();
  const landing = element("main > .landing");
  expect(texts("h1", landing)).toEqual(["Aula fixtures"]);
  expect(landing.querySelector("header p")?.textContent).toBe("Small videos that the tests use.");
  const play = element(".landing a.play");
  expect([play.textContent, play.getAttribute("href"), play.dataset["id"]]).toEqual([
    "Play the first video",
    "/site/first/",
    "first",
  ]);
  expect(landing.querySelector(".counts")?.textContent).toBe("2 series · 3 videos");
  // One row for each series, in order: its title (a link to its page), its count of videos and
  // "See the series".
  const rows = [...landing.querySelectorAll<HTMLElement>("section.series-row")];
  expect(
    rows.map((row) => [row.querySelector("h2")?.textContent, row.querySelector("h2 a")?.getAttribute("href")]),
  ).toEqual([
    ["Basics", "/site/basics/"],
    ["Embeds", "/site/embeds/"],
  ]);
  expect(rows.map((row) => row.getAttribute("aria-labelledby"))).toEqual(["series-basics", "series-embeds"]);
  expect(rows.map((row) => row.querySelector("h2 + span")?.textContent)).toEqual(["2 videos", "1 video"]);
  expect(
    rows.map((row) => [
      row.querySelector(".see-series")?.textContent,
      row.querySelector(".see-series")?.getAttribute("href"),
    ]),
  ).toEqual([
    ["See the series", "/site/basics/"],
    ["See the series", "/site/embeds/"],
  ]);
  // A card: a link to the player of its video, with its thumbnail, its number in its series, its
  // title and its count of chapters.
  const [basics] = rows;
  const cards = [...(basics?.querySelectorAll<HTMLAnchorElement>("a.card") ?? [])];
  expect(cards.map((card) => [card.getAttribute("href"), card.querySelector(".title")?.textContent])).toEqual([
    ["/site/first/", "1. First"],
    ["/site/short/", "2. Short"],
  ]);
  expect(cards.map((card) => card.querySelector(".title + span")?.textContent)).toEqual(["3 chapters", "1 chapter"]);
  // The picture area of each card: an empty box for its video, with no image file.
  expect(cards.map((card) => card.querySelector<HTMLElement>(".thumbnail")?.dataset["video"])).toEqual([
    "first",
    "short",
  ]);
  expect(landing.querySelector("img")).toBeNull();
  expect(texts(".title", rows[1])).toEqual(["1. Clip"]);
  // A card shows no text of its video: only the list of the series page has it.
  expect(landing.textContent).not.toContain("The text of the first video.");
  // The landing page ends the splash.
  await vi.waitFor(() => {
    expect(open?.settled()).toBeGreaterThan(0);
  });
});

test("the arrow of a row shows only when cards are past its right edge", async () => {
  open = await listed("", LIBRARY, "list");
  const row = element(".series-row ol.cards");
  const more = element(".series-row button.more");
  expect(more.hidden).toBe(true);
  expect(more.getAttribute("aria-label")).toBe("Next videos of Basics");
  // happy-dom has no layout: the row is 300 px wide with 600 px of cards.
  Object.defineProperty(row, "clientWidth", { configurable: true, value: 300 });
  Object.defineProperty(row, "scrollWidth", { configurable: true, value: 600 });
  shown(() => {
    row.dispatchEvent(new Event("scroll"));
  });
  expect(more.hidden).toBe(false);
  // Scrolled to the end: no card is past the edge.
  Object.defineProperty(row, "scrollLeft", { configurable: true, value: 300 });
  shown(() => {
    row.dispatchEvent(new Event("scroll"));
  });
  expect(more.hidden).toBe(true);
});

test("a click on a card plays its video in the player (`choose`); a click with a key is the browser's", async () => {
  open = await listed("", LIBRARY, "list");
  const chosen: string[] = [];
  open.page.onViewerChoice = (name) => chosen.push(name);
  const card = element('.landing a.card[data-id="short"]');
  const plain = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  shown(() => {
    card.dispatchEvent(plain);
  });
  expect(plain.defaultPrevented).toBe(true);
  expect(chosen).toEqual(["short"]);
  const withKey = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
  card.dispatchEvent(withKey);
  expect(withKey.defaultPrevented).toBe(false);
  expect(chosen).toEqual(["short"]);
  // "Play the first video" plays the first video of the first series.
  shown(() => {
    element(".landing a.play").click();
  });
  expect(chosen).toEqual(["short", "first"]);
});

test("the page of a series of a library: the trail, the thumbnails of its first videos, its title, counts and description, Play, the numbered list of its videos and the next series", async () => {
  open = await listed("basics/", LIBRARY, "list");
  expect(document.querySelector("main > .side")).toBeNull();
  const page = element("main > .series-page");
  // The trail: the landing page, then the series.
  const trail = element(".series-page nav.trail");
  expect(trail.getAttribute("aria-label")).toBe("Trail");
  expect([...trail.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
    ["Aula fixtures", "/site/"],
  ]);
  expect(trail.querySelector('[aria-current="page"]')?.textContent).toBe("Basics");
  // The mosaic: the picture areas of its first four videos.
  expect([...page.querySelectorAll<HTMLElement>(".mosaic .thumbnail")].map((box) => box.dataset["video"])).toEqual([
    "first",
    "short",
  ]);
  expect(texts("h1", page)).toEqual(["Basics"]);
  expect(page.querySelector(".counts")?.textContent).toBe("2 videos · 4 chapters");
  expect(page.textContent).toContain("The first steps.");
  const play = element(".series-page a.play");
  expect([play.textContent, play.dataset["id"], play.getAttribute("href")]).toEqual(["Play", "first", "/site/first/"]);
  // The numbered list: each row a link to its player, with its number, its thumbnail, its title, the
  // text of its first paragraph (when it has one) and its count of chapters.
  const items = [...page.querySelectorAll<HTMLAnchorElement>("ol.videos a.item")];
  expect(
    items.map((item) => [
      item.getAttribute("href"),
      item.querySelector(".number")?.textContent,
      item.querySelector<HTMLElement>(".thumbnail")?.dataset["video"],
      item.querySelector(".title")?.textContent,
      item.querySelector(".description")?.textContent,
      item.querySelector(".title")?.parentElement?.lastElementChild?.textContent,
    ]),
  ).toEqual([
    ["/site/first/", "1.", "first", "First", "The text of the first video.", "3 chapters"],
    ["/site/short/", "2.", "short", "Short", undefined, "1 chapter"],
  ]);
  // A row plays its video too.
  const chosen: string[] = [];
  open.page.onViewerChoice = (name) => chosen.push(name);
  shown(() => {
    items[1]?.click();
  });
  expect(chosen).toEqual(["short"]);
  // The next series: a link to its page, with its count of videos.
  const following = element(".series-page a.next-series");
  expect(following.getAttribute("href")).toBe("/site/embeds/");
  expect(following.textContent).toBe("Next seriesEmbeds · 1 video");
  await vi.waitFor(() => {
    expect(open?.settled()).toBeGreaterThan(0);
  });
});

test("the last series has no next series", async () => {
  open = await listed("embeds/", LIBRARY, "list");
  expect(texts(".series-page h1", null)).toEqual(["Embeds"]);
  expect(document.querySelector(".series-page .next-series")).toBeNull();
});

test("a root series: the site root is its page, with no trail and no next series", async () => {
  const listing = seriesListing("Course", [video("intro", "Intro", ["video"]), video("rates", "Rates", ["video"])]);
  open = await listed("", listing, "list");
  expect(texts(".series-page h1", null)).toEqual(["Course"]);
  expect(document.querySelector(".series-page .trail")).toBeNull();
  expect(document.querySelector(".series-page .next-series")).toBeNull();
  expect(texts(".series-page ol.videos .title", null)).toEqual(["Intro", "Rates"]);
  expect(document.querySelector(".landing")).toBeNull();
});

test("a video of a library shows the player and its side column, not a page of the list", async () => {
  open = await listed("short/", LIBRARY);
  shown(() => {
    open?.page.pick("short");
  });
  expect(document.querySelector(".landing, .series-page")).toBeNull();
  expect(document.querySelector("main > .side")).not.toBeNull();
});

test("the link All videos of the side column goes to the site root, for a library and a root series; a root video has none", async () => {
  open = await listed("short/", LIBRARY);
  shown(() => {
    open?.page.pick("short");
  });
  const all = element(".side a.all-videos");
  expect([all.textContent, all.getAttribute("href")]).toEqual(["All videos", "/site/"]);
  open.root.unmount();

  open = await listed(
    "intro/",
    seriesListing("Course", [video("intro", "Intro", ["video"]), video("rates", "Rates", ["video"])]),
  );
  shown(() => {
    open?.page.pick("intro");
  });
  expect(element(".side a.all-videos").getAttribute("href")).toBe("/site/");
  open.root.unmount();

  const rootVideo: Listing = { ...seriesListing("Intro", [video("intro", "Intro", ["video"])]), root: "video" };
  open = await listed("", rootVideo);
  shown(() => {
    open?.page.pick("intro");
  });
  expect(document.querySelector("main > .side")).not.toBeNull();
  expect(document.querySelector(".all-videos")).toBeNull();
});
