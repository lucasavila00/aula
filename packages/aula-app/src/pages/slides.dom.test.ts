import { afterEach, expect, test, vi } from "vitest";

import type { Video } from "@beff/aula-video";
import { type LoadedText, openPage, shown, type TestPage } from "../fixtures/page.ts";

// The slides page (#1262) in the dom tests: the canvas gives no picture here (no
// `transferControlToOffscreen`), so the fake slides service records what the page asked to
// paint (fixtures/page.ts); the painted frame itself is checked in render/still.test.ts and
// the sampler tests, and in the browser in web-tests.

let open: TestPage | null = null;
afterEach(() => {
  open?.root.unmount();
  open = null;
});

const LOADED: LoadedText = {
  titles: ["Intro", "A dot appears", "Two dots"],
  paragraphs: [[], ["A dot appears.", "It moves."], ["Two dots."]],
};

const VIDEOS: Video[] = [
  { id: "intro", title: "Intro", sections: [], views: ["video", "article", "slides"] },
  { id: "rates", title: "Rates", sections: [], views: ["video"] },
];

/** The page at `path` with intro chosen and loaded, as the build gives it. */
async function loaded(path: string): Promise<TestPage> {
  const page = await openPage(path, { intro: LOADED });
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

/** Waits until slide `id` is settled (painted). */
async function settled(id: string): Promise<void> {
  await vi.waitFor(() => {
    expect(document.querySelector("section.slides")?.getAttribute("data-settled")).toBe(id);
  });
}

/** Dispatches a keydown of `pressed` on the window of the page. */
const pressKey = (pressed: string): void => {
  shown(() => {
    document.defaultView?.dispatchEvent(new KeyboardEvent("keydown", { key: pressed, bubbles: true }));
  });
};

const section = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>("section.slides");
  if (!found) throw new Error("the slides section is not there");
  return found;
};

test("a cold link to a paragraph slide lands settled on it, with its text as the name of the canvas and its notes as the alt text", async () => {
  open = await loaded("intro/slides/#c1p2");
  await settled("c1p2");
  expect(document.querySelector("main")?.dataset["view"]).toBe("slides");
  // The player is hidden here, and none of its controls show.
  expect(document.querySelector<HTMLElement>(".player")?.hidden).toBe(true);
  const canvas = section().querySelector("canvas");
  expect(canvas?.getAttribute("role")).toBe("img");
  expect(canvas?.getAttribute("aria-label")).toBe("It moves.");
  expect(canvas?.getAttribute("aria-describedby")).toBe("slide-alt");
  expect(document.querySelector("#slide-alt")?.textContent).toBe("notes of 1.1");
  // No count, and no link to play this paragraph in the video.
  expect(section().querySelector(".count")).toBeNull();
  expect(section().textContent).not.toContain("Play this paragraph in the video");
  expect(section().textContent).not.toContain("Play this chapter in the video");
  expect(section().querySelector("a.play-paragraph")).toBeNull();
  // One chapter asked for, and its paragraph's frame painted without the chrome.
  expect(open.slid.asked).toEqual(["intro/1"]);
  const shownNow = open.slid.shown.at(-1);
  expect(shownNow?.chrome).toBe(false);
  expect(shownNow?.frame).toBe(1);
  // No player control is in the slides: Previous and Next are round icon buttons, and the
  // progress dots are buttons named for their slides, grouped by chapter. The current dot
  // (c1p2, the fourth slide) is filled and larger; the dots before it are in the accent and
  // the dots after it grey (data-state, styled in app.css).
  const previous = section().querySelector<HTMLButtonElement>(".previous-slide");
  const nextButton = section().querySelector<HTMLButtonElement>(".next-slide");
  expect([previous?.textContent, previous?.getAttribute("aria-label")]).toEqual(["‹", "Previous slide"]);
  expect([nextButton?.textContent, nextButton?.getAttribute("aria-label")]).toEqual(["›", "Next slide"]);
  const groups = [...section().querySelectorAll(".slide-dots-group")].map((group) =>
    [...group.querySelectorAll(".slide-dot")].map((dot) => dot.getAttribute("data-slide")),
  );
  expect(groups).toEqual([["c0"], ["c1", "c1p1", "c1p2"], ["c2", "c2p1"]]);
  const dots = [...section().querySelectorAll<HTMLButtonElement>(".slide-dot")].map((dot) => [
    dot.getAttribute("data-slide"),
    dot.getAttribute("aria-label"),
    dot.getAttribute("data-state"),
    dot.getAttribute("aria-current"),
  ]);
  expect(dots).toEqual([
    ["c0", "Intro", "before", null],
    ["c1", "A dot appears", "before", null],
    ["c1p1", "A dot appears.", "before", null],
    ["c1p2", "It moves.", "current", "true"],
    ["c2", "Two dots", "after", null],
    ["c2p1", "Two dots.", "after", null],
  ]);
});

test("Previous and Next replace the fragment (no history entry); Back leaves the slides", async () => {
  open = await loaded("intro/");
  const { router } = open;
  expect(router.history.length).toBe(1);
  // Into the slides by the switch (a push), settled on the title slide.
  shown(() => {
    document.querySelector<HTMLElement>('nav[aria-label="Views"] a[href="/site/intro/slides/"]')?.click();
  });
  await settled("c0");
  expect(router.history.length).toBe(2);
  // Next twice: the fragment follows by replace, so the length does not grow.
  shown(() => {
    section().querySelector<HTMLButtonElement>(".next-slide")?.click();
  });
  await settled("c1");
  shown(() => {
    section().querySelector<HTMLButtonElement>(".next-slide")?.click();
  });
  await settled("c1p1");
  expect(router.history.length).toBe(2);
  expect(router.history.location.hash).toBe("#c1p1");
  // Back leaves the slides, to the player.
  shown(() => {
    router.history.back();
  });
  await vi.waitFor(() => {
    expect(document.querySelector("main")?.dataset["view"]).toBe("video");
  });
});

test("a click on a progress dot goes to its slide by replace", async () => {
  open = await loaded("intro/slides/#c0");
  await settled("c0");
  const { router } = open;
  expect(router.history.length).toBe(1);
  const dot = [...section().querySelectorAll<HTMLButtonElement>(".slide-dot")].find(
    (one) => one.getAttribute("data-slide") === "c2p1",
  );
  expect(dot?.getAttribute("aria-label")).toBe("Two dots.");
  shown(() => {
    dot?.click();
  });
  await settled("c2p1");
  expect(router.history.length).toBe(1);
  expect(router.history.location.hash).toBe("#c2p1");
  // The current dot moved with the slide.
  expect(section().querySelector(".slide-dot[data-state='current']")?.getAttribute("data-slide")).toBe("c2p1");
  // A key with the focus in a dot is the dot's, not the carousel's.
  dot?.focus();
  shown(() => {
    dot?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  });
  expect(section().getAttribute("data-settled")).toBe("c2p1");
});

test("the arrow and Home/End keys walk the slides when the focus is not in a control, and a swipe does too", async () => {
  open = await loaded("intro/slides/#c1p1");
  await settled("c1p1");
  pressKey("ArrowRight");
  await settled("c1p2");
  pressKey("Home");
  await settled("c0");
  pressKey("End");
  await settled("c2p1");
  // On the last slide, Next is the link to the next video's slides.
  pressKey("ArrowLeft");
  await settled("c2");
  // A key with the focus in a button is the button's.
  const next = section().querySelector<HTMLButtonElement>(".next-slide");
  next?.focus();
  shown(() => {
    next?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  });
  expect(section().getAttribute("data-settled")).toBe("c2");
  // A swipe left on the canvas goes to the next slide.
  const swipe = (x0: number, x1: number): void => {
    shown(() => {
      section().dispatchEvent(
        new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true, clientX: x0, clientY: 100 }),
      );
      section().dispatchEvent(
        new PointerEvent("pointerup", { pointerType: "touch", bubbles: true, clientX: x1, clientY: 102 }),
      );
    });
  };
  swipe(300, 120);
  await settled("c2p1");
  swipe(120, 300);
  await settled("c2");
});

test("a chapter slide is its card frame with the chrome, and the Chapters list links to the chapter slides", async () => {
  open = await loaded("intro/slides/#c2");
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
