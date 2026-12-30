// The slides of a video (#1262): the slides page asks for one chapter at a time (what it shows
// of it: saved/protocol.ts), and the render task paints the current slide, live, on the page's
// canvas (render/render-task.ts). The chapter's scene stays in the paint worker (#1324);
// the page carries no bytes of it. Nothing is painted or kept for
// slides the viewer has not reached: a chapter is asked for once, when navigation needs a
// chapter first (or ahead of time, when the page asks for the chapter before and after one settled),
// and kept until the files change, as the stills of the article are.
//
// The navigation of the slide show lives here, made one time for the app (#1526): the view
// (pages/slides.tsx) reads `state`, gives its canvas with the ref callback `canvas`, and calls
// `go` and `step`; the app gives each keydown of the document to `key` and the place of the URL
// to `placed` (at its start and after each change). The open slide is only here, never in the URL
// (ADR 48): the slides open at the last open slide of the video, and at the title slide after a load of
// the page or after the slides of another video.
//
// The target slide moves at the click (#1324): one variable holds it, `at` follows it at once —
// before any await — so the current dot shows the new slide on the click, and the buttons,
// the keys, swipe and the dots all step from that target, never from the painted slide. A
// second click while the chapter paints therefore steps one slide from the target, exactly
// as clicked. While the target's chapter is not painted, `waiting` names it and, after the
// player's own indicator delay (`DELAY` of playback.ts), `showWaiting` turns on. When a slide
// settles, the chapters before and after it are asked for ahead of time, so a step into a new
// chapter usually finds its data ready.

import { createStore, type Readable } from "@tanstack/store";

import type { DocumentCapability } from "./capabilities.ts";
import type { Capabilities } from "@beff/diy";
import { once } from "aula-engine";
import { settled, type Either } from "aula-contract/either";
import type { ParagraphTimes } from "aula-contract";

import { END_SLIDE, SLIDE_MOVE_SECONDS, slideMoveTime, slidesOf, type SlideRef } from "./slide-list.ts";
import { getSideMemoized } from "./page-views.ts";
import { DELAY } from "./playback.ts";
import { paintSlide } from "./render/client.ts";
import { getVideosMemoized, type VideosIo } from "./saved/page-videos.ts";
import { type ChapterSlidesMeta, slideChapterKey } from "./saved/protocol.ts";
import type { ToSlide } from "./render/protocol.ts";
import type { Place } from "./route.ts";
import { getSplashMemoized } from "./splash/splash.ts";

type SlidesCapabilities = Capabilities<DocumentCapability | VideosIo>;

/** What the slides view shows of the navigation. */
interface SlidesState {
  /** The index of the target slide. */
  at: number;
  /** The id of the slide last painted and settled. */
  settled: string | null | undefined;
  /** The paragraphs of the chapter of the settled slide. */
  info: { chapter: number; paragraphs: readonly ParagraphTimes[] } | null | undefined;
  /** The chapter the target waits to be painted: the frame is busy from the click. */
  waiting: number | null | undefined;
  /** The wait has passed the player's indicator delay: the ring and its text show. */
  showWaiting: boolean;
}

const SLIDES_START: SlidesState = { at: 0, settled: null, info: null, waiting: null, showWaiting: false };

/** The slides of the videos of the site. */
export interface Slides {
  /** What the page shows of timeline chapter `chapter` (0: the title card) of the video
   * `name`: the same request gives the same promise. A chapter that fails to load is a Left. */
  chapter(name: string, chapter: number): Promise<Either<unknown, ChapterSlidesMeta | null | undefined>>;
  /** Paints one slide frame on the slides canvas, live. */
  show(message: ToSlide): Promise<void>;
  /** The next animation frame: its time, in milliseconds (#1350). */
  frame(): Promise<number>;
  /** What the slides view shows of the navigation. */
  state: Readable<SlidesState>;
  // The members below are functions, not methods: the view passes them on unbound (a ref
  // callback, a click handler).
  /** The ref callback of the slides `<canvas>`: it paints the last open slide there, and keeps
   * the canvas's backing size. Its cleanup stops the navigation of that canvas. */
  canvas: (element: HTMLCanvasElement) => () => void;
  /** Goes to slide `index` (a dot, a chapter of the side column, Home, End). */
  go: (index: number) => void;
  /** Steps `delta` slides from the target (#1324), never from the painted slide. */
  step: (delta: number) => void;
  /** A keydown of the document: Left, Right, Home and End walk the slides while they show. */
  key: (event: KeyboardEvent) => void;
  /** The URL is at `place`: the slides of its video open. */
  placed: (place: Place) => void;
}

/** The backing size of the slide canvas: its CSS size times the device pixel ratio, at
 * least the stills' 1280×720, so its textures are planned once. */
function backingSize(canvas: HTMLCanvasElement): { width: number; height: number } {
  const rect = canvas.getBoundingClientRect();
  const ratio = canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1;
  return {
    width: Math.max(1280, Math.round(rect.width * ratio)),
    height: Math.max(720, Math.round(rect.height * ratio)),
  };
}

/** The paragraph of `data` whose window holds second `time`, or null before the first. */
function paragraphAt(data: ChapterSlidesMeta, time: number): number | null | undefined {
  const at = data.paragraphs.findIndex(({ windowSeconds: [from, to] }) => time >= from && time < to);
  return at < 0 ? null : at;
}

/** True when the focus is in a link, a button or a field out of the slides: Home and End then do
 * not walk the slides (the link or button keeps its own keys). */
function inControl(target: EventTarget | null | undefined): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest("a, button, input, textarea, select, [contenteditable]") != null &&
    target.closest(".slides") == null
  );
}

/** Moves the focus from the tab that opened the slides to the slides: the tabs move with the arrow keys and
 * keep them from the page. With the focus at another place (a load of the page), nothing moves. */
function takeFocus(canvas: HTMLCanvasElement): void {
  if (canvas.ownerDocument.activeElement?.matches("[role=tab]") !== true) return;
  canvas.closest<HTMLElement>(".slides")?.focus({ preventScroll: true });
}

/** The `input` types that hold text, whose Left and Right move the caret. A missing or unknown
 * `type` defaults to `text` in HTML, and the `type` property of an `HTMLInputElement` gives that
 * default too, so it is a text type here as well. */
const TEXT_INPUT_TYPES = new Set(["text", "search", "email", "url", "tel", "password"]);

/** True when the focus is in a text field: a `textarea`, a `[contenteditable]`, or an `input` of
 * a text type. Left and Right there move the caret, and the slides do not move. Everywhere else
 * (a button, a link, a select, a non-text field, the body) Left and Right step the slides. */
function inTextField(target: EventTarget | null | undefined): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const field = target.closest("textarea, [contenteditable], input");
  if (field == null) return false;
  if (field.matches("textarea, [contenteditable]")) return true;
  return field instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(field.type);
}

/** The slide last painted on the canvas (its chapter's key included). */
type Shown = { slide: SlideRef; seconds: number; key: string; textSeconds: number | null | undefined };

/** The slides of the videos, made on their first use: the paint worker loads a chapter's slides
 * on demand (saved/client.ts), and its slide task paints the current slide
 * live. The slides are the `slidesOf` of the side column (view.ts). A move
 * between slides is timed by the animation frames (`page.frame`). A slide that settled
 * ends the loading splash. */
export function getSlidesMemoized(capabilities: SlidesCapabilities): Slides {
  return once(capabilities, "slides", () => videoSlides(capabilities));
}

/** What the page shows of timeline chapter `at` of the video `name`, asked for one time. */
function getSlidesChapterMemoized(
  capabilities: Capabilities<VideosIo>,
  name: string,
  at: number,
): Promise<ChapterSlidesMeta | null | undefined> {
  return once(capabilities, `slides-chapter:${String(at)}/${name}`, async () =>
    getVideosMemoized(capabilities).slides(name, at, slideChapterKey(name, at)),
  );
}

function videoSlides(capabilities: SlidesCapabilities): Slides {
  /** Gives `message` to the slide task: it paints the slide. */
  const slideTask = (message: ToSlide): Promise<void> => paintSlide(capabilities, message);
  /** The next animation frame: its time, in milliseconds. */
  const nextFrame = (): Promise<number> =>
    new Promise((resolve) => {
      capabilities.page.frame(resolve);
    });
  const state = createStore<SlidesState>(SLIDES_START);
  const chapter = (name: string, at: number): Promise<Either<unknown, ChapterSlidesMeta | null | undefined>> =>
    settled(getSlidesChapterMemoized(capabilities, name, at));
  /** The canvas of the slides view: null while the view does not show. */
  let canvasNow: HTMLCanvasElement | null | undefined = null;
  /** The canvas given to the render worker (once): StrictMode attaches a ref twice, and a
   * canvas is transferred only once. */
  let given: HTMLCanvasElement | null | undefined = null;
  let shown: Shown | null | undefined = null;
  /** The target slide (#1324): the one value every step starts from. */
  let target: SlideRef | null | undefined = null;
  /** The number of the last navigation: a stale move paints no more. */
  let move = 0;
  /** The indicator delay timer of the current navigation. */
  let waitTimer: number | null | undefined = null;
  /** The last open slide, of the last video whose slides showed: it stays when the canvas goes. */
  let last: { video: string; index: number } | null | undefined = null;
  /** The place of the URL that the app last gave to `placed`. */
  let place: Place = { video: null, view: "video" };

  const set = (change: Partial<SlidesState>): void => {
    state.setState((now) => ({ ...now, ...change }));
  };
  /** The window of the canvas, for the indicator's delay timer and the reduced motion. */
  const view = (): Window | null | undefined => canvasNow?.ownerDocument.defaultView;
  /** The video of the URL, when the side column has it loaded, and its slides. */
  const loaded = (video: string | null | undefined): { video: string; slides: SlideRef[] } | null | undefined => {
    const { chapters: titles, paragraphs, chosen, after } = getSideMemoized(capabilities).get();
    if (video == null || chosen !== video || titles.length === 0 || paragraphs.length !== titles.length) return null;
    return { video, slides: slidesOf({ paragraphs, after }) };
  };

  /** Stops the indicator delay of the navigation `seq` started, and hides the indicator. */
  const endWaiting = (seq: number): void => {
    if (seq !== move) return;
    if (waitTimer != null) view()?.clearTimeout(waitTimer);
    waitTimer = null;
    set({ waiting: null, showWaiting: false });
  };

  /** Starts waiting for chapter `at` at navigation `seq`: busy at once, the ring after `DELAY`. */
  const startWaiting = (seq: number, at: number): void => {
    if (waitTimer != null) view()?.clearTimeout(waitTimer);
    waitTimer = null;
    set({ waiting: at, showWaiting: false });
    const pageWindow = view();
    if (pageWindow == null) return;
    waitTimer = pageWindow.setTimeout(() => {
      if (seq === move) set({ showWaiting: true });
    }, DELAY * 1000);
  };

  /** Gives the canvas to the render worker, one time, and keeps its backing size. */
  const giveCanvas = async (): Promise<void> => {
    const element = canvasNow;
    if (!element || given === element) return;
    given = element;
    if (typeof element.transferControlToOffscreen !== "function") return;
    await slideTask({ kind: "canvas", canvas: element.transferControlToOffscreen(), ...backingSize(element) });
  };

  /** Asks for the chapters before and after `at` ahead of time (#1324), fire-and-forget: a
   * chapter that fails to load ahead of time does not crash navigation; stepping into it throws it
   * in the usual way. */
  const prefetch = (video: string, slides: readonly SlideRef[], at: number): void => {
    for (const neighbour of [at - 1, at + 1]) {
      if (!slides.some((slide) => slide.chapter === neighbour)) continue;
      void chapter(video, neighbour);
    }
  };

  /** Paints `dest` (settled on its frame), scrubbing along its chapter's timeline from `from`
   * when both are paragraph slides of that chapter. Navigation `seq` owns the indicator: it
   * clears as this slide settles. */
  const paint = async (
    video: string,
    slides: readonly SlideRef[],
    dest: SlideRef,
    from: Shown | null | undefined,
    seq: number,
  ): Promise<void> => {
    /** This paint is superseded, or its canvas went while it flew (#1386). */
    const gone = (): boolean => seq !== move;
    const data = await chapter(video, dest.chapter);
    if (gone()) return;
    if (data._tag === "Left") throw data.left;
    const meta = data.right;
    if (meta == null) {
      endWaiting(seq);
      return;
    }
    await giveCanvas();
    if (gone()) return;
    const timeOf = (slide: SlideRef): number =>
      slide.paragraph == null ? meta.cardSeconds : (meta.paragraphs[slide.paragraph]?.stillSeconds ?? 0);
    const send = async (seconds: number, paragraph: number | null | undefined): Promise<void> => {
      const textSeconds = paragraph == null ? null : meta.paragraphs[paragraph]?.textSeconds;
      await slideTask({
        kind: "show",
        key: meta.key,
        seconds,
        ambientSeconds: seconds,
        textSeconds,
      } satisfies ToSlide);
      shown = { slide: dest, seconds, key: meta.key, textSeconds };
    };
    const reduced = view()?.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (
      from != null &&
      from.slide.chapter === dest.chapter &&
      from.slide.paragraph != null &&
      dest.paragraph != null &&
      reduced !== true
    ) {
      // The move is timed by the clock (#1350): at each animation frame, the time in the chapter at
      // the share `slideMoveShare` of the way, from the picture on the screen now. A slow paint
      // skips refreshes of the screen, and the move still ends on time.
      const fromTime = from.seconds;
      const toTime = timeOf(dest);
      let start: number | null | undefined = null;
      let painted = fromTime;
      for (;;) {
        const now = await nextFrame();
        if (gone()) return;
        start ??= now;
        const seconds = (now - start) / 1000;
        const time = slideMoveTime(fromTime, toTime, seconds);
        if (time !== painted || seconds >= SLIDE_MOVE_SECONDS) {
          const paragraph =
            paragraphAt(meta, time) ??
            (Math.abs(time - fromTime) <= Math.abs(toTime - time) ? from.slide.paragraph : dest.paragraph);
          await send(time, paragraph);
          if (gone()) return;
          painted = time;
        }
        if (seconds >= SLIDE_MOVE_SECONDS) break;
      }
    } else {
      await send(timeOf(dest), dest.paragraph);
    }
    if (gone()) return;
    set({ settled: dest.id, info: { chapter: dest.chapter, paragraphs: meta.paragraphs } });
    endWaiting(seq);
    getSplashMemoized(capabilities).end();
    // The slide has settled: ask for the chapters before and after it ahead of time (#1324).
    prefetch(video, slides, dest.chapter);
  };

  /** Goes to `dest`: the target and `at` move at once, before any await (#1324), and the engine
   * paints there. The frame waits (busy, then the indicator after the delay) only when the
   * target's chapter is not the painted one. */
  const goTo = (video: string, slides: readonly SlideRef[], dest: SlideRef): void => {
    if (dest.id === target?.id) return;
    const from = shown;
    target = dest;
    const seq = ++move;
    const index = slides.findIndex((slide) => slide.id === dest.id);
    last = { video, index };
    set({ at: index });
    // The end screen is over the canvas, which keeps its picture.
    if (dest.id === END_SLIDE) {
      endWaiting(seq);
      set({ settled: dest.id });
      getSplashMemoized(capabilities).end();
      return;
    }
    if (from == null || from.key !== slideChapterKey(video, dest.chapter)) {
      startWaiting(seq, dest.chapter);
    } else {
      endWaiting(seq);
    }
    void paint(video, slides, dest, from, seq);
  };

  /** Opens the slides at the last open slide of the video (the title slide: none), when the canvas, the place of the URL and the loaded video
   * are all there: the canvas can come before or after the place. */
  const open = (): void => {
    const here = loaded(place.video);
    if (canvasNow == null || place.view !== "slides" || target != null || here == null) return;
    const dest = here.slides[last?.video === here.video ? last.index : 0];
    if (dest != null) goTo(here.video, here.slides, dest);
  };

  const go = (index: number): void => {
    const here = loaded(place.video);
    if (canvasNow == null || here == null) return;
    const dest = here.slides[Math.min(Math.max(index, 0), here.slides.length - 1)];
    if (dest != null) goTo(here.video, here.slides, dest);
  };

  const step = (delta: number): void => {
    const here = loaded(place.video);
    if (canvasNow == null || here == null) return;
    const current = here.slides[Math.min(state.state.at, here.slides.length - 1)] ?? here.slides[0];
    const base = target ?? shown?.slide ?? current;
    if (base == null) return;
    go(here.slides.findIndex((slide) => slide.id === base.id) + delta);
  };

  return {
    chapter,
    show: slideTask,
    frame: nextFrame,
    state,
    canvas: (element) => {
      canvasNow = element;
      // The canvas keeps the size of its box (a resize, a turn of the phone).
      const Observer = element.ownerDocument.defaultView?.ResizeObserver;
      const observer =
        Observer == null
          ? null
          : new Observer(() => {
              if (given !== element || typeof element.transferControlToOffscreen !== "function") return;
              void slideTask({ kind: "size", ...backingSize(element) });
            });
      observer?.observe(element);
      takeFocus(element);
      open();
      return () => {
        observer?.disconnect();
        if (waitTimer != null) element.ownerDocument.defaultView?.clearTimeout(waitTimer);
        waitTimer = null;
        // A paint still in flight settles stale, and paints nothing (#1386).
        move += 1;
        if (canvasNow === element) canvasNow = null;
        state.setState(() => SLIDES_START);
        target = null;
        shown = null;
      };
    },
    go,
    step,
    // Left and Right step the slides wherever the focus is in the app — on a button (Next,
    // Previous, a dot), a link, a select or the body — except in a text field, where they
    // move the caret, and on a tab, where they move between the tabs. They step from the target
    // (#1324), like the buttons and the swipe. Home and End walk the slides when the focus is not
    // in a control out of the slides.
    key: (event) => {
      if (canvasNow == null) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        if (inTextField(event.target)) return;
        step(event.key === "ArrowLeft" ? -1 : 1);
      } else if (event.key === "Home" || event.key === "End") {
        if (inControl(event.target)) return;
        const here = loaded(place.video);
        go(event.key === "Home" ? 0 : (here?.slides.length ?? 1) - 1);
      } else return;
      event.preventDefault();
    },
    placed: (now) => {
      place = now;
      open();
    },
  };
}
