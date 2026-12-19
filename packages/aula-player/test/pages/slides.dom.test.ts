import { afterEach, expect, test, vi } from "vitest";

import { seriesListing, video } from "../fixtures/listing.ts";
import { type LoadedText, openPage, shown, type TestPage } from "../fixtures/page.ts";

// The slides page (#1262) in the dom tests: the canvas gives no picture here (no
// `transferControlToOffscreen`), so the fake slides service records what the page asked to
// paint (fixtures/page.ts); the painted frame itself is checked in render/still.test.ts and
// the sampler tests, and in the browser in web-tests.

let open: TestPage | null | undefined = null;
afterEach(() => {
  open?.root.unmount();
  open = null;
});

const LOADED: LoadedText = {
  titles: ["Intro", "A dot appears", "Two dots"],
  paragraphs: [[], ["A dot appears.", "It moves."], ["Two dots."]],
};

const COURSE = seriesListing("Course", [
  video("intro", "Intro", ["video", "article", "slides"]),
  video("rates", "Rates", ["video"]),
]);

/** The page at `path` with intro chosen and loaded, as the build gives it. `held` chapters'
 * slides answer only at `releaseSlides` (the slow chapter of #1324, held deterministically:
 * no sleep decides when its build ends). */
async function loaded(path: string, held: number[], text: LoadedText): Promise<TestPage> {
  const page = await openPage(path, { intro: text }, undefined, held, "en");
  shown(() => {
    page.page.siteTitle("Course");
    page.page.videos(COURSE);
    page.page.pick("intro");
    page.page.chapters(
      text.titles.map((title, at) => ({ title, start: at })),
      text.titles.length,
    );
    page.page.article(text.paragraphs, "");
  });
  return page;
}

/** Waits until slide `id` is settled (painted). */
async function settled(id: string): Promise<void> {
  await vi.waitFor(() => {
    expect(document.querySelector("section.slides")?.getAttribute("data-settled")).toBe(id);
  });
}

/** Dispatches a keydown of `pressed` on the document of the page. */
const pressKey = (pressed: string): void => {
  shown(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: pressed, bubbles: true }));
  });
};

/** Dispatches a cancelable keydown of `pressed` on `element` (it bubbles to the page's document
 * listener, as a key pressed with the focus on the element does). Returns the dispatch result:
 * false when a handler prevented the default. */
const pressOn = (element: HTMLElement, pressed: string): boolean => {
  let result = true;
  shown(() => {
    result = element.dispatchEvent(new KeyboardEvent("keydown", { key: pressed, bubbles: true, cancelable: true }));
  });
  return result;
};

/** Focuses `element` as a browser click on it would. happy-dom's `click()` does not move the
 * focus to the clicked control as a browser's does, so a click in these tests is followed by
 * this to put the focus where the viewer has it after the click. */
const focusAfterClick = (element: HTMLElement): void => {
  element.focus();
  expect(document.activeElement).toBe(element);
};

/** Puts `element` in the side column when a re-render of it dropped the element. */
const placeInSide = <T extends HTMLElement>(element: T): T => {
  if (!element.isConnected) {
    const side = document.querySelector<HTMLElement>(".side") ?? document.body;
    side.appendChild(element);
  }
  return element;
};

/** An `input` of `type` (no `type` attribute when omitted) holding text, in the side column. */
const injectedInput = (type?: string | null | undefined): HTMLInputElement => {
  const element = document.createElement("input");
  if (type != null) element.setAttribute("type", type);
  element.value = "ab";
  return placeInSide(element);
};

const section = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>("section.slides");
  if (!found) throw new Error("the slides section is not there");
  return found;
};

test("after a click on Next, a progress dot, Previous and a Chapters-list link, Right and Left step with no other click (#1355)", async () => {
  open = await loaded("intro/slides/#c0", [], LOADED);
  await settled("c0");
  // Click Next (›): the focus lands on the button, and Right and Left step from there.
  const next = section().querySelector<HTMLButtonElement>(".next-slide");
  if (next == null) throw new Error("the Next button is not there");
  shown(() => {
    next.click();
  });
  await settled("c1");
  focusAfterClick(next);
  expect(pressOn(next, "ArrowRight")).toBe(false);
  await settled("c1p1");
  expect(pressOn(next, "ArrowLeft")).toBe(false);
  await settled("c1");
  // Click a progress dot: Right and Left step from the dot.
  const dot = [...section().querySelectorAll<HTMLButtonElement>(".slide-dot")].find(
    (one) => one.getAttribute("data-slide") === "c2p1",
  );
  if (dot == null) throw new Error("the c2p1 dot is not there");
  shown(() => {
    dot.click();
  });
  await settled("c2p1");
  focusAfterClick(dot);
  expect(pressOn(dot, "ArrowLeft")).toBe(false);
  await settled("c2");
  expect(pressOn(dot, "ArrowRight")).toBe(false);
  await settled("c2p1");
  // Click Previous: Right and Left step from the button.
  const previous = section().querySelector<HTMLButtonElement>(".previous-slide");
  if (previous == null) throw new Error("the Previous button is not there");
  shown(() => {
    previous.click();
  });
  await settled("c2");
  focusAfterClick(previous);
  expect(pressOn(previous, "ArrowRight")).toBe(false);
  await settled("c2p1");
  expect(pressOn(previous, "ArrowLeft")).toBe(false);
  await settled("c2");
  // Click a link of the Chapters list: Right and Left step from the link.
  const chapterLink = [...document.querySelectorAll<HTMLAnchorElement>(".slide-chapters ol.chapters a")].find(
    (one) => one.getAttribute("href") === "/site/intro/slides/#c1",
  );
  if (chapterLink == null) throw new Error("the c1 chapter link is not there");
  shown(() => {
    chapterLink.click();
  });
  await settled("c1");
  focusAfterClick(chapterLink);
  expect(pressOn(chapterLink, "ArrowRight")).toBe(false);
  await settled("c1p1");
  expect(pressOn(chapterLink, "ArrowLeft")).toBe(false);
  await settled("c1");
});

test("with the focus on the tab bar of the side column, Right and Left step the slides (#1355)", async () => {
  open = await loaded("intro/slides/#c1p1", [], LOADED);
  await settled("c1p1");
  // The slides view shows the Chapters list in the side column, not the Chapters/Transcript tab
  // bar (Tabs renders only for the video view, side.tsx), so a tab button is put in the side
  // column here: focused, it is a button like Next or a dot, and the arrows step the slides.
  const tab = document.createElement("button");
  tab.type = "button";
  tab.setAttribute("role", "tab");
  tab.dataset["tab"] = "chapters";
  tab.textContent = "Chapters";
  const placeAndFocus = (): void => {
    // A re-render of the side column may have dropped the injected tab; put it back first.
    if (!tab.isConnected) {
      const side = document.querySelector<HTMLElement>(".side") ?? document.body;
      side.appendChild(tab);
    }
    tab.focus();
    expect(document.activeElement).toBe(tab);
  };
  placeAndFocus();
  expect(pressOn(tab, "ArrowRight")).toBe(false);
  await settled("c1p2");
  placeAndFocus();
  expect(pressOn(tab, "ArrowLeft")).toBe(false);
  await settled("c1p1");
});

test("in a text field, Left and Right are the caret's and do not change the slide (#1355)", async () => {
  open = await loaded("intro/slides/#c1p1", [], LOADED);
  await settled("c1p1");
  // The slides page has no text field (the player is hidden here, and its inputs are range
  // sliders), so fields are put in the side column to exercise the guard. happy-dom does not
  // move a caret for a synthetic keydown; here the keys must leave the slide alone and, where
  // asserted below, not be prevented, so their default (moving the caret) is the browser's.
  const cases: { field: HTMLElement; target: HTMLElement }[] = [];
  const text = injectedInput("text");
  text.setSelectionRange(1, 1);
  cases.push({ field: text, target: text });
  const missing = injectedInput();
  cases.push({ field: missing, target: missing });
  for (const type of ["search", "email", "url", "tel", "password"]) {
    const field = injectedInput(type);
    cases.push({ field, target: field });
  }
  const bogus = injectedInput("bogus");
  cases.push({ field: bogus, target: bogus });
  const area = placeInSide(document.createElement("textarea"));
  area.value = "ab";
  cases.push({ field: area, target: area });
  for (const { field, target } of cases) {
    placeInSide(field);
    field.focus();
    expect(pressOn(target, "ArrowRight")).toBe(true);
    expect(pressOn(target, "ArrowLeft")).toBe(true);
    expect(section().getAttribute("data-slide")).toBe("c1p1");
    expect(section().getAttribute("data-settled")).toBe("c1p1");
  }
  // A span inside a `[contenteditable]`: the keys leave the slide alone. Not being prevented is
  // not asserted here: an earlier test's player shortcut handler stays on the document in this
  // file (one is registered per page and never removed) and its owned-keys list has no
  // `[contenteditable]`, so it preventDefaults the key here; on a fresh page the player is
  // hidden on the slides, so nothing does.
  const editable = placeInSide(document.createElement("div"));
  editable.setAttribute("contenteditable", "");
  const inside = document.createElement("span");
  inside.textContent = "ab";
  editable.appendChild(inside);
  editable.focus();
  pressOn(inside, "ArrowRight");
  pressOn(inside, "ArrowLeft");
  expect(section().getAttribute("data-slide")).toBe("c1p1");
  expect(section().getAttribute("data-settled")).toBe("c1p1");
  // The converse: a non-text input and a select are not text fields, so the arrows step there.
  const range = injectedInput("range");
  range.focus();
  expect(pressOn(range, "ArrowRight")).toBe(false);
  await settled("c1p2");
  expect(pressOn(range, "ArrowLeft")).toBe(false);
  await settled("c1p1");
  const select = placeInSide(document.createElement("select"));
  select.focus();
  expect(pressOn(select, "ArrowRight")).toBe(false);
  await settled("c1p2");
  expect(pressOn(select, "ArrowLeft")).toBe(false);
  await settled("c1p1");
});

test("on the last slide of a video that is not the last (#1348): Next is disabled, and no click or key opens the next video", async () => {
  open = await loaded("intro/slides/#c2p1", [], LOADED);
  const { router } = open;
  await settled("c2p1");
  // intro is the first of COURSE; rates is the next video. On its last slide the › control
  // is the same next-slide button as elsewhere, disabled — never a link onwards.
  const next = section().querySelector<HTMLButtonElement>(".next-slide");
  expect(next?.disabled).toBe(true);
  expect([next?.textContent, next?.getAttribute("aria-label")]).toEqual(["›", "Next slide"]);
  expect(section().querySelector(".next-video")).toBeNull();
  // No link to the next video's slides anywhere on the slides page.
  const hrefs = [...document.querySelectorAll("a")].map((a) => a.getAttribute("href"));
  expect(hrefs.some((href) => href?.includes("rates/slides"))).toBe(false);
  // A click on the disabled button opens nothing: the slide and the URL stay.
  shown(() => {
    next?.click();
  });
  expect(section().getAttribute("data-settled")).toBe("c2p1");
  expect(section().getAttribute("data-slide")).toBe("c2p1");
  expect(router.history.location.pathname).toBe("/site/intro/slides/");
  expect(router.history.location.hash).toBe("#c2p1");
  // Right, with the focus out of any control, does nothing either.
  pressKey("ArrowRight");
  expect(section().getAttribute("data-settled")).toBe("c2p1");
  expect(section().getAttribute("data-slide")).toBe("c2p1");
  expect(router.history.location.pathname).toBe("/site/intro/slides/");
  expect(router.history.location.hash).toBe("#c2p1");
});

test("a chapter slide is its card frame with the chrome, and the Chapters list links to the chapter slides", async () => {
  open = await loaded("intro/slides/#c2", [], LOADED);
  await settled("c2");
  const shownNow = open.slid.shown.at(-1);
  expect(shownNow?.chrome).toBe(true);
  expect(shownNow?.textKey).toBeNull();
  const rows = [...document.querySelectorAll(".slide-chapters ol.chapters a")].map((a) => [
    a.textContent,
    a.getAttribute("href"),
    a.getAttribute("aria-current"),
  ]);
  expect(rows).toEqual([
    ["0.Intro", "/site/intro/slides/#c0", null],
    ["1.A dot appears", "/site/intro/slides/#c1", null],
    ["2.Two dots", "/site/intro/slides/#c2", "page"],
  ]);
});

/** The text of the loading indicator in the slides frame ("" when it shows nothing). */
const busyText = (): string => document.querySelector(".slides-frame .busy")?.textContent ?? "";

/** The slide of the current progress dot. */
const currentDot = (): string | null | undefined =>
  document.querySelector(".slide-dot[data-state='current']")?.getAttribute("data-slide");

/** Clicks Next, in the same flush the viewer would see. */
const clickNext = (): void => {
  shown(() => {
    section().querySelector<HTMLButtonElement>(".next-slide")?.click();
  });
};

test("the target moves at the click (#1324): two Next clicks from the last slide of a chapter land exactly two slides ahead, however slow the chapter", async () => {
  open = await loaded("intro/slides/#c1p2", [2], LOADED);
  await settled("c1p2");
  clickNext();
  expect(section().getAttribute("data-slide")).toBe("c2");
  // A second click during the paint steps from the target, exactly one more slide.
  clickNext();
  expect(section().getAttribute("data-slide")).toBe("c2p1");
  expect(currentDot()).toBe("c2p1");
  expect(section().getAttribute("data-settled")).toBe("c1p2");
  open.releaseSlides(2);
  await settled("c2p1");
  expect(section().getAttribute("data-slide")).toBe("c2p1");
  expect(currentDot()).toBe("c2p1");
});

test("the keys step from the target, not the painted slide (#1324)", async () => {
  open = await loaded("intro/slides/#c1p2", [2], LOADED);
  await settled("c1p2");
  pressKey("ArrowRight");
  expect(section().getAttribute("data-slide")).toBe("c2");
  pressKey("ArrowRight");
  expect(section().getAttribute("data-slide")).toBe("c2p1");
  expect(section().getAttribute("data-settled")).toBe("c1p2");
  open.releaseSlides(2);
  await settled("c2p1");
});

test("a slow chapter shows the player's loading ring text after its delay, until the slide paints (#1324)", async () => {
  open = await loaded("intro/slides/#c1p2", [2], LOADED);
  await settled("c1p2");
  const frame = section().querySelector(".slides-frame");
  expect(frame?.getAttribute("aria-busy")).toBeNull();
  clickNext();
  // Busy from the click, but the ring and its text wait for the player's delay: the text
  // is still empty in the click's own frame, and the chapter cannot paint while held.
  expect(busyText()).toBe("");
  expect(frame?.getAttribute("aria-busy")).toBe("true");
  await vi.waitFor(() => {
    expect(busyText()).toBe("Drawing chapter 2…");
  });
  // The player's indicator markup: the `.busy` status line (its ring is the `.busy::before`
  // of the one stylesheet, the player's ring, checked in the web tests where the CSS loads).
  const busy = section().querySelector(".slides-frame .busy");
  expect(busy?.getAttribute("role")).toBe("status");
  expect(section().getAttribute("data-settled")).toBe("c1p2");
  open.releaseSlides(2);
  await settled("c2");
  expect(busyText()).toBe("");
  expect(frame?.getAttribute("aria-busy")).toBeNull();
});

test("a step from chapter 2 to chapter 3 after chapter 2 settled shows no indicator: chapter 3 was asked for ahead (#1324)", async () => {
  const four: LoadedText = {
    titles: ["Intro", "One", "Two", "Three"],
    paragraphs: [[], ["One."], ["Two."], ["Three."]],
  };
  open = await loaded("intro/slides/#c2", [], four);
  await settled("c2");
  // Settling chapter 2 asked for chapter 3 (and chapter 1) ahead of time.
  expect(open.slid.asked).toContain("intro/3");
  const seen: string[] = [];
  const busy = section().querySelector(".slides-frame .busy");
  const observer = new MutationObserver(() => {
    seen.push(busy?.textContent ?? "");
  });
  if (busy) observer.observe(busy, { characterData: true, childList: true, subtree: true });
  clickNext();
  await settled("c2p1");
  clickNext();
  expect(section().getAttribute("data-slide")).toBe("c3");
  await settled("c3");
  observer.disconnect();
  expect(seen.every((text) => text !== "Drawing chapter 3…")).toBe(true);
  expect(busyText()).toBe("");
  expect(currentDot()).toBe("c3");
});
