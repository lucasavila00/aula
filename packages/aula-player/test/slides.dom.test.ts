import { expect, test, vi } from "vitest";

import { PAGE_DATA_ID } from "aula-engine";

import { getSideMemoized } from "../src/page-views.ts";
import type { ToSlide } from "../src/render/protocol.ts";
import type { Place } from "../src/route.ts";
import { SIDE_START } from "../src/shell.ts";
import { getSlidesMemoized } from "../src/slides.ts";
import { fakePageBag, pageDataJson, unused } from "./fixtures/page-bag.ts";

// The navigation of the slide show (slides.ts) on a fake page: the build answers each
// chapter (or holds it), the slide task records what it paints, and the URL is a variable that
// the show replaces. The view of it, in the whole page, is in pages/slides.dom.test.ts.

/** The document of a show: the page's data, and a splash that has not ended. */
function showDocument(): Document {
  document.body.innerHTML = "";
  const data = document.createElement("script");
  data.id = PAGE_DATA_ID;
  data.type = "application/json";
  data.textContent = pageDataJson("en", ["aula/george"]);
  const splash = document.createElement("div");
  splash.id = "splash";
  document.body.append(data, splash);
  return document;
}

/** The paragraphs of each chapter of intro: the title card, two, one. */
const PARAGRAPHS = [[], ["A dot appears.", "It moves."], ["Two dots."]];

/** A slide show on fakes, at the fragment `hash` of the slides of intro, loaded. */
function fakeShow(hash: string, held: number[]) {
  const place: Place = { video: "intro", view: "slides", hash };
  const replaced: string[] = [];
  const painted: Extract<ToSlide, { kind: "show" }>[] = [];
  const asked: number[] = [];
  const gates = new Map(held.map((chapter) => [chapter, Promise.withResolvers<void>()]));
  let clock = 0;
  const capabilities = fakePageBag({
    document: showDocument(),
    build: {
      stills: unused,
      thumbnail: unused,
      slides: async (_name, chapter, key) => {
        asked.push(chapter);
        await gates.get(chapter)?.promise;
        const paragraphs = PARAGRAPHS[chapter] ?? [];
        return {
          key,
          cardFrame: 0,
          frames: paragraphs.map((_, p) => p),
          windows: paragraphs.map((_, p) => [p, p + 1] as [number, number]),
          alts: paragraphs.map((_, p) => `notes ${String(p)}`),
          embeds: paragraphs.map(() => false),
          textKeys: paragraphs.map(() => null),
        };
      },
    },
    render: {
      stills: unused,
      thumbnail: unused,
      slide: (message) => {
        if (message.kind === "show") painted.push(message);
        return Promise.resolve({ frame: message.kind === "show" ? message.frame : -1 });
      },
    },
    // A fake frame clock: each animation frame is one second after the one before.
    frame: (callback) => {
      clock += 1000;
      queueMicrotask(() => {
        callback(clock);
      });
    },
  });
  getSideMemoized(capabilities).setState(() => ({
    ...SIDE_START,
    chosen: "intro",
    chapters: PARAGRAPHS.map((_, at) => ({ title: `Chapter ${String(at)}`, start: at })),
    paragraphs: PARAGRAPHS,
  }));
  const slides = getSlidesMemoized(capabilities);
  /** The splash ended: a slide settled. */
  const done = { ended: () => document.getElementById("splash")?.getAttribute("data-state") === "done" };
  // The URL: the show is at `place`, and its moves replace the fragment.
  slides.placed(place);
  slides.moved((_video, id) => {
    replaced.push(id);
    place.hash = id;
  });
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  return {
    slides,
    canvas,
    place,
    replaced,
    painted,
    asked,
    done,
    release: (chapter: number) => gates.get(chapter)?.resolve(),
  };
}

/** A keydown of `key` on `target`; true when no handler prevented its default. */
const press = (show: ReturnType<typeof fakeShow>, key: string, target: EventTarget): boolean => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  Object.defineProperty(event, "target", { value: target });
  show.slides.key(event);
  return !event.defaultPrevented;
};

const settledOn = async (show: ReturnType<typeof fakeShow>, id: string): Promise<void> => {
  await vi.waitFor(() => {
    expect(show.slides.state.get().settled).toBe(id);
  });
};

test("the cleanup of the canvas: a paint in flight paints nothing, the state starts again, the keys do nothing, and the next canvas paints the slide of the URL", async () => {
  const show = fakeShow("c2", [2]);
  const cleanup = show.slides.canvas(show.canvas);
  // The chapter is held: the frame waits on it.
  expect(show.slides.state.get()).toMatchObject({ at: 4, waiting: 2 });
  cleanup();
  expect(show.slides.state.get()).toEqual({ at: 0, settled: null, info: null, waiting: null, showWaiting: false });
  expect(press(show, "ArrowRight", document.body)).toBe(true);
  show.release(2);
  // The held chapter answers: the paint that waited on it goes on first, and finds its canvas gone.
  await show.slides.chapter("intro", 2);
  expect(show.painted).toEqual([]);
  expect(show.slides.state.get().settled).toBeNull();
  // A new canvas of the view paints the slide of the URL again.
  const again = document.createElement("canvas");
  document.body.append(again);
  const cleanupAgain = show.slides.canvas(again);
  await settledOn(show, "c2");
  expect(show.painted).toHaveLength(1);
  cleanupAgain();
});
