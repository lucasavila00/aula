import { afterEach, expect, test } from "vitest";

import type { Listing } from "aula-engine";
import { library, series, video } from "../fixtures/listing.ts";
import { openPage, shown, type TestPage } from "../fixtures/page.ts";

// The pages of the list (#1642): the landing page of a library, the page of a series, the
// links up and to the next playlist.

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

test("the cards and the series links point at their pages under the root of the site", async () => {
  open = await listed("", LIBRARY, "list");
  expect(element(".landing .card[data-id='first']").getAttribute("href")).toBe("/site/first/");
  expect(element(".series-row .series-link").getAttribute("href")).toBe("/site/basics/");
  expect(element(".landing .play-first").getAttribute("href")).toBe("/site/first/");
});

test("the way up and the way on: a video of a library goes up to the page of its playlist, which goes up to all videos and on to the next playlist; the last playlist has no next", async () => {
  open = await listed("short/", LIBRARY);
  shown(() => {
    open?.page.pick("short");
  });
  expect(texts(".side .up-link", null)).toEqual(["Basics"]);
  expect(element(".side .up-link").getAttribute("href")).toBe("/site/basics/");
  open.root.unmount();
  open = await listed("basics/", LIBRARY, "list");
  expect(texts(".playlist-page h1", null)).toEqual(["Basics"]);
  expect(texts(".playlist-page .item .title", null)).toEqual(["1. First", "2. Short"]);
  expect(element(".playlist-page .up-link").getAttribute("href")).toBe("/site/");
  expect(element(".playlist-page .next-playlist").getAttribute("href")).toBe("/site/embeds/");
  open.root.unmount();
  open = await listed("embeds/", LIBRARY, "list");
  expect(texts(".playlist-page h1", null)).toEqual(["Embeds"]);
  expect(document.querySelector(".playlist-page .next-playlist")).toBeNull();
});
