import { afterEach, expect, test } from "vitest";

import { seriesListing, video } from "../fixtures/listing.ts";
import { type LoadedText, openPage, shown, type TestPage } from "../fixtures/page.ts";

// The article (#1261, #1283): it ends the splash when it shows, and scrolls to the section of
// the URL when it showed late (a cold link): the router scrolled before the text was there.

let open: TestPage | null | undefined = null;
afterEach(() => {
  open?.root.unmount();
  open = null;
});

const LOADED: LoadedText = {
  titles: ["Intro", "A dot appears", "Two dots"],
  paragraphs: [[], ["A dot appears.", "It moves."], ["Two dots."]],
};

const COURSE = seriesListing("Course", [video("intro", "Intro", ["video", "article"])]);

/** Records the ids of the elements scrolled into view, in place of happy-dom's `scrollIntoView`,
 * which does nothing; the disposal puts it back. */
function scrolls(): { ids: string[] } & Disposable {
  const proto = HTMLElement.prototype;
  const own = Object.getOwnPropertyDescriptor(proto, "scrollIntoView");
  const ids: string[] = [];
  Object.defineProperty(proto, "scrollIntoView", {
    configurable: true,
    writable: true,
    value(this: HTMLElement) {
      ids.push(this.id);
    },
  });
  return {
    ids,
    [Symbol.dispose]: () => {
      if (own == null) Reflect.deleteProperty(proto, "scrollIntoView");
      else Object.defineProperty(proto, "scrollIntoView", own);
    },
  };
}

/** The build gives the page the loaded video of intro. */
const load = (page: TestPage): void => {
  shown(() => {
    page.page.siteTitle("Course");
    page.page.videos(COURSE);
    page.page.pick("intro");
    page.page.chapters(
      LOADED.titles.map((title, at) => ({ title, start: at })),
      LOADED.titles.length,
    );
    page.page.paragraphs(LOADED.paragraphs);
  });
};

test("a cold link to a section: the article shows late, ends the splash, and scrolls to the section of the URL", async () => {
  using scrolled = scrolls();
  open = await openPage("intro/article/#c1p2", { intro: LOADED }, undefined, [], "en");
  expect(document.querySelector("main article")).toBeNull();
  expect(open.settled()).toBe(0);
  expect(scrolled.ids).toEqual([]);
  load(open);
  expect(document.getElementById("c1p2")?.textContent).toContain("It moves.");
  expect(open.settled()).toBeGreaterThan(0);
  // StrictMode attaches the ref twice: each attach scrolls to the same section.
  expect(new Set(scrolled.ids)).toEqual(new Set(["c1p2"]));
});

test("an article that shows with no section in the URL ends the splash and scrolls nowhere", async () => {
  using scrolled = scrolls();
  open = await openPage("intro/article/", { intro: LOADED }, undefined, [], "en");
  load(open);
  expect(open.settled()).toBeGreaterThan(0);
  expect(scrolled.ids).toEqual([]);
});
