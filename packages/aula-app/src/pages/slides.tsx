// The slides of a video (#1262), a route of the app (#1281): one slide for the title card
// (`#c0`), one for each chapter (`#c<n>`, its card frame, with the chrome) and one for each
// paragraph (`#c<n>p<m>`, the last frame that shows only its picture, `paragraphStillFrame`,
// with its text in a solid bottom band in the same frame, #1311). The page paints one slide at a time, live,
// on its canvas with the render task's sampler and painter (render/render-task.ts): no
// slide picture is made or kept for slides the viewer has not reached, and the site
// writes no slide picture files. There is no new camera or render mechanism: a move between
// two paragraph slides of a chapter paints the sampler frames along the chapter's own
// timeline from one slide's frame to the next (with the chapter's existing camera), timed by
// the clock on one smooth curve (#1350: 90 % of the way at 0.6 s, a long tail, settled at
// 8 s, `slideMoveShare` of @beff/aula-video), and lands settled on the target; across chapters it cuts,
// as the video cuts to a card. The browser only holds the canvas and the navigation: it
// sends the target slide to the engine, and the fragment follows the slide by replace (no
// history entry), so Back leaves the slides. The player hides and pauses here, and `main`
// has `data-view="slides"`. The controls are the carousel's own — Previous/Next and the
// progress dots, grouped by chapter, on one row under the frame, the Left/Right/Home/End
// keys and swipe — never the player's.
//
// The target slide moves at the click (#1324): one ref holds it, `at` follows it at once —
// before any await — so the current dot shows the new slide on the click, and the buttons,
// the keys, swipe and the dots all step from that target, never from the painted slide. A
// second click while the chapter paints therefore steps one slide from the target, exactly
// as clicked. While the target's chapter is not painted, the frame carries `aria-busy` and,
// after the player's own indicator delay, the player's loading indicator (below). When a
// slide settles, the chapters before and after it are asked for ahead of time, so a step
// into a new chapter usually finds its data ready. And no chapter bytes cross this thread:
// the build worker sends a chapter's scene and text scenes straight to the render worker
// (#1324, build/host.ts, render/render-task.ts); this page posts only small messages that
// name the chapter and the frame to show, and keeps only what it shows (`alts`, `embeds`,
// `frames`, `windows` and the keys).

import { useParams, useRouter, useRouterState } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import { useEffect, useRef, useState } from "react";

import { SLIDE_MOVE_SECONDS, slideMoveFrame, slideOf, slideRefs, type SlideRef } from "@beff/aula-video";

import { type ChapterSlidesMeta, slideChapterKey } from "../build/protocol.ts";
import { DELAY } from "../playback.ts";
import type { ToSlide } from "../render/protocol.ts";
import { waitText } from "../view.ts";
import { useShell } from "./context.ts";

/** A swipe is a touch that moves at least this many pixels sideways on the canvas. */
const SWIPE_PX = 40;

/** The paragraph of `data` whose window holds frame `k`, or null before the first. */
function paragraphAtFrame(data: ChapterSlidesMeta, k: number): number | null | undefined {
  const at = data.windows.findIndex(([from, to]) => k >= from && k < to);
  return at < 0 ? null : at;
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

/** True when the focus is in a link, a button or a field: Home and End then do not walk the
 * slides (the link or button keeps its own keys). */
function inControl(target: EventTarget | null | undefined): boolean {
  return (
    target instanceof HTMLElement && target.closest("a, button, input, textarea, select, [contenteditable]") != null
  );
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

export function Slides() {
  const shell = useShell();
  const router = useRouter();
  const video = useParams({ strict: false }).video;
  const hash = useRouterState({ select: (state) => state.location.hash });
  const revision = useSelector(shell.slides.revision, (now) => now);
  const { chapters, paragraphs, chosen } = useSelector(
    shell.side,
    (side) => {
      const { chapters: selectedChapters, paragraphs: selectedParagraphs, chosen: selectedChosen } = side;
      return { chapters: selectedChapters, paragraphs: selectedParagraphs, chosen: selectedChosen };
    },
    { compare: shallow },
  );
  const ready = video != null && chosen === video && chapters.length > 0 && paragraphs.length === chapters.length;
  const slides = slideRefs(paragraphs.map((paragraph) => paragraph.length));
  const [at, setAt] = useState(0);
  const [settled, setSettled] = useState<string | null | undefined>(null);
  const [info, setInfo] = useState<{ chapter: number; alts: string[]; embeds: boolean[] } | null | undefined>(null);
  /** The chapter the target waits to be painted, and whether its wait has passed the
   * player's indicator delay (`DELAY` of playback.ts, the player's own: a fast chapter does
   * not make the indicator flash). The frame is busy from the click; the ring and its text
   * show only after the delay, and clear when the slide paints. */
  const [waiting, setWaiting] = useState<number | null | undefined>(null);
  const [showWaiting, setShowWaiting] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  /** The canvas given to the render worker (once). */
  const given = useRef<HTMLCanvasElement | null | undefined>(null);
  /** The slide last painted on the canvas (its chapter's key included). */
  const shown = useRef<
    { slide: SlideRef; frame: number; key: string; textKey: string | null | undefined } | null | undefined
  >(null);
  /** The target slide (#1324): the one ref every step starts from. It moves at the click,
   * before the chapter paints, and `at` follows it at once. */
  const targetRef = useRef<SlideRef | null | undefined>(null);
  /** The number of the last navigation: a stale move paints no more. */
  const move = useRef(0);
  /** Whether this mount is still the page: toggling the view away unmounts it (#1386), and a
   * paint still in flight then settles stale here, so it paints nothing — its canvas ref is
   * gone, and its `show` would reach the render worker before the next mount gives its canvas. */
  const mounted = useRef(true);
  /** The indicator delay timer of the current navigation. */
  const waitTimer = useRef<number | null | undefined>(null);
  /** The fragment the last navigation replaced the URL with: its own change is no navigation. */
  const replaced = useRef<string | null | undefined>(null);
  const touch = useRef<{ x: number; y: number } | null | undefined>(null);
  const current = slides[Math.min(at, slides.length - 1)] ?? slides[0];

  /** The window of the page, for the indicator's delay timer. */
  const view = (): Window | null | undefined => shell.main.ownerDocument.defaultView;

  /** Stops the indicator delay of the navigation `seq` started, and hides the indicator. */
  const endWaiting = (seq: number): void => {
    if (seq !== move.current) return;
    if (waitTimer.current != null) view()?.clearTimeout(waitTimer.current);
    waitTimer.current = null;
    setWaiting(null);
    setShowWaiting(false);
  };

  /** Starts waiting for chapter `chapter` at navigation `seq`: busy at once, the ring and
   * "Drawing chapter <n>…" (the player's words, `waitText` of view.ts) after `DELAY`. */
  const startWaiting = (seq: number, chapter: number): void => {
    if (waitTimer.current != null) view()?.clearTimeout(waitTimer.current);
    waitTimer.current = null;
    setWaiting(chapter);
    setShowWaiting(false);
    const pageWindow = view();
    if (pageWindow == null) return;
    waitTimer.current = pageWindow.setTimeout(() => {
      if (seq === move.current) setShowWaiting(true);
    }, DELAY * 1000);
  };

  /** Gives the canvas to the render worker, one time, and keeps its backing size. */
  const giveCanvas = async (): Promise<void> => {
    const element = canvas.current;
    if (!element || given.current === element) return;
    given.current = element;
    if (typeof element.transferControlToOffscreen !== "function") return;
    await shell.slides.show({
      kind: "canvas",
      canvas: element.transferControlToOffscreen(),
      ...backingSize(element),
    });
  };

  /** Asks for the chapters before and after `chapter` ahead of time (#1324), fire-and-forget
   * as elsewhere (`void … .catch(() => undefined)`, wake.ts): a chapter that fails to load
   * ahead of time does not crash navigation; stepping into it asks in the usual way. */
  const prefetch = (chapter: number): void => {
    if (video == null) return;
    for (const neighbour of [chapter - 1, chapter + 1]) {
      if (!slides.some((slide) => slide.chapter === neighbour)) continue;
      // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- a chapter asked for ahead of time that fails does not crash navigation; stepping into it asks in the usual way (#1324)
      void shell.slides.chapter(video, neighbour, revision).catch(() => undefined);
    }
  };

  /** Paints `target` (settled on its frame), scrubbing along its chapter's timeline from
   * `from` when both are paragraph slides of that chapter. Navigation `seq` owns the
   * indicator: it clears as this slide settles. */
  const paint = async (target: SlideRef, from: typeof shown.current, seq: number): Promise<void> => {
    if (video == null) return;
    /** This paint is superseded, or its mount unmounted while it flew (#1386). */
    const gone = (): boolean => seq !== move.current || !mounted.current;
    const data = await shell.slides.chapter(video, target.chapter, revision);
    if (gone()) return;
    if (data == null) {
      endWaiting(seq);
      return;
    }
    await giveCanvas();
    if (gone()) return;
    const frameOf = (slide: SlideRef): number =>
      slide.paragraph == null ? data.cardFrame : (data.frames[slide.paragraph] ?? 0);
    const send = async (frame: number, paragraph: number | null | undefined): Promise<void> => {
      const textKey = paragraph == null ? null : (data.textKeys[paragraph] ?? null);
      await shell.slides.show({
        kind: "show",
        key: data.key,
        frame,
        camera: frame,
        chrome: paragraph == null && frame === frameOf(target),
        textKey,
      } satisfies ToSlide);
      shown.current = { slide: target, frame, key: data.key, textKey };
    };
    const reduced = canvas.current?.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (
      from != null &&
      from.slide.chapter === target.chapter &&
      from.slide.paragraph != null &&
      target.paragraph != null &&
      reduced !== true
    ) {
      // The move is timed by the clock (#1350): at each animation frame, the timeline frame at
      // the share `slideMoveShare` of the way, from the frame on the screen now. A slow paint
      // skips frames, and the move still ends on time.
      const fromFrame = from.frame;
      const toFrame = frameOf(target);
      let start: number | null | undefined = null;
      let painted = fromFrame;
      for (;;) {
        const now = await shell.slides.frame();
        if (gone()) return;
        start ??= now;
        const seconds = (now - start) / 1000;
        const k = slideMoveFrame(fromFrame, toFrame, seconds);
        if (k !== painted || seconds >= SLIDE_MOVE_SECONDS) {
          const paragraph =
            paragraphAtFrame(data, k) ??
            (Math.abs(k - fromFrame) <= Math.abs(toFrame - k) ? from.slide.paragraph : target.paragraph);
          await send(k, paragraph);
          if (gone()) return;
          painted = k;
        }
        if (seconds >= SLIDE_MOVE_SECONDS) break;
      }
    } else {
      await send(frameOf(target), target.paragraph);
    }
    if (gone()) return;
    setSettled(target.id);
    setInfo({ chapter: target.chapter, alts: data.alts, embeds: data.embeds });
    endWaiting(seq);
    shell.settled();
    // The slide has settled: ask for the chapters before and after it ahead of time (#1324).
    prefetch(target.chapter);
  };

  /** Goes to `dest`: the target and `at` move at once, before any await (#1324), and the
   * engine paints there. The frame waits (busy, then the indicator after the delay) only
   * when the target's chapter is not the painted one. From the controls (`navigate`) the
   * fragment follows by replace; from the URL itself the fragment is already the
   * destination, and navigating would bounce a Back that passes through this view. */
  const goTo = (dest: SlideRef, navigate: boolean): void => {
    if (video == null || dest.id === targetRef.current?.id) return;
    const from = shown.current;
    targetRef.current = dest;
    const seq = ++move.current;
    setAt(slides.findIndex((slide) => slide.id === dest.id));
    if (from == null || from.key !== slideChapterKey(revision, video, dest.chapter)) {
      startWaiting(seq, dest.chapter);
    } else {
      endWaiting(seq);
    }
    if (navigate) {
      replaced.current = dest.id;
      void router.navigate({
        to: "/$video/slides/",
        params: { video: video ?? "" },
        hash: dest.id,
        replace: true,
      });
    }
    void paint(dest, from, seq);
  };

  /** Goes to slide `index` (a dot, Home, End), with the fragment by replace. */
  const go = (index: number): void => {
    const dest = slides[Math.min(Math.max(index, 0), slides.length - 1)];
    if (dest != null) goTo(dest, true);
  };

  /** Steps `delta` slides from the target (#1324), never from the painted slide: a step
   * during a paint goes one slide from the target, exactly as clicked. */
  const step = (delta: number): void => {
    const base = targetRef.current ?? shown.current?.slide ?? current;
    if (base == null) return;
    go(slides.findIndex((slide) => slide.id === base.id) + delta);
  };

  // This mount is the page, until the view toggles away and unmounts it (#1386): the cleanup
  // marks it, so a paint still in flight (its chapter held, say) settles stale and sends no
  // `show`. StrictMode's double mount marks and re-marks it in the same commit, before any
  // paint continues, so it does not settle a live paint stale.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (waitTimer.current != null) shell.main.ownerDocument.defaultView?.clearTimeout(waitTimer.current);
      waitTimer.current = null;
    };
  }, [shell]);

  // The slide of the URL: on a cold load it lands settled (nothing shown yet, so no move);
  // a change of the fragment from outside (a Chapters link, Back and Forward) navigates
  // there. The fragment this view replaced the URL with is its own navigation, already run.
  const hashId = hash.startsWith("#") ? hash.slice(1) : hash;
  useEffect(() => {
    if (!ready || video == null) return;
    const dest = slideOf(slides, hashId === "" ? "c0" : hashId);
    if (dest.id === targetRef.current?.id) {
      if (replaced.current === dest.id) replaced.current = null;
      return;
    }
    if (dest.id === shown.current?.slide.id) {
      targetRef.current = shown.current.slide;
      return;
    }
    if (replaced.current === dest.id) {
      replaced.current = null;
      return;
    }
    goTo(dest, false);
  });

  // The canvas keeps the size of its box (a resize, a turn of the phone).
  useEffect(() => {
    const element = canvas.current;
    if (!element || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => {
      if (given.current !== element || typeof element.transferControlToOffscreen !== "function") return;
      void shell.slides.show({ kind: "size", ...backingSize(element) });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [ready, shell]);

  // Left and Right step the slides wherever the focus is in the app — on a button (Next,
  // Previous, a dot, a tab), a link, a select or the body — except in a text field, where they
  // move the caret. They step from the target (#1324), like the buttons and the swipe. Home and
  // End keep their rule: they walk the slides only when the focus is not in a control.
  useEffect(() => {
    const pageWindow = shell.main.ownerDocument.defaultView;
    if (!ready || pageWindow == null) return undefined;
    const key = (event: KeyboardEvent): void => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        if (inTextField(event.target)) return;
        step(event.key === "ArrowLeft" ? -1 : 1);
      } else if (event.key === "Home" || event.key === "End") {
        if (inControl(event.target)) return;
        go(event.key === "Home" ? 0 : slides.length - 1);
      } else return;
      event.preventDefault();
    };
    pageWindow.addEventListener("keydown", key);
    return () => {
      pageWindow.removeEventListener("keydown", key);
    };
  });

  if (!ready || video == null || current == null) return null;
  const title = chapters[0]?.title ?? "";
  const here = info != null && info.chapter === current.chapter ? info : null;
  const alt = current.paragraph == null ? "" : (here?.alts[current.paragraph] ?? "");
  const name =
    current.paragraph == null
      ? (chapters[current.chapter]?.title ?? title)
      : (paragraphs[current.chapter]?.[current.paragraph] ?? "");
  const index = slides.findIndex((slide) => slide.id === current.id);
  const embed = current.paragraph == null ? false : (here?.embeds[current.paragraph] ?? false);
  /** The name of a slide for assistive tools: its chapter title, or its paragraph text. */
  const nameOf = (slide: SlideRef): string =>
    slide.paragraph == null
      ? (chapters[slide.chapter]?.title ?? title)
      : (paragraphs[slide.chapter]?.[slide.paragraph] ?? "");
  // The dots, grouped by chapter in slide order.
  const groups: { chapter: number; items: { slide: SlideRef; position: number }[] }[] = [];
  slides.forEach((slide, position) => {
    const group = groups.find((one) => one.chapter === slide.chapter);
    if (group) group.items.push({ slide, position });
    else groups.push({ chapter: slide.chapter, items: [{ slide, position }] });
  });
  // On a phone only the current chapter's dots show, flanked by the numbers of the chapter
  // before and the chapter after it (app.css).
  const groupChapters = groups.map((group) => group.chapter);
  const beforeChapter = groupChapters.filter((chapter) => chapter < current.chapter).at(-1) ?? null;
  const afterChapter = groupChapters.find((chapter) => chapter > current.chapter) ?? null;
  return (
    <div className="pr-gutter-right pb-end-6 pl-gutter-left medium:mx-auto medium:w-(--aula-column) medium:px-0 wide:col-start-1 wide:row-start-1 wide:w-full wide:pt-aula-6 wide:pr-aula-6 wide:pl-wide-left">
      <section
        className="slides mx-auto w-full wide:max-w-none"
        aria-label={shell.strings.views.slides}
        data-slide={current.id}
        data-settled={settled ?? ""}
        onPointerDown={(event) => {
          if (event.pointerType === "touch") touch.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={(event) => {
          const from = touch.current;
          touch.current = null;
          if (from == null || event.pointerType !== "touch") return;
          const dx = event.clientX - from.x;
          if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(event.clientY - from.y)) return;
          step(dx < 0 ? 1 : -1);
        }}
      >
        <div className="slides-frame mt-aula-3 touch-none" aria-busy={waiting == null ? undefined : true}>
          <canvas
            ref={canvas}
            role="img"
            aria-label={name}
            aria-describedby={alt === "" ? undefined : "slide-alt"}
            className="block size-full"
          />
          {/* The player's loading indicator (#1324): the same `.waits` box, `.busy` status
              line and ring (app.css) as the player's, in the middle of the frame while the
              target's chapter draws. Empty — and hidden — when nothing waits, or the wait
              has not passed the player's delay yet. */}
          <div className="waits">
            <p className="busy" role="status" aria-live="polite">
              {showWaiting && waiting != null ? waitText({ kind: "draw", chapter: waiting }, shell.strings) : ""}
            </p>
          </div>
        </div>
        {alt === "" ? null : (
          <span id="slide-alt" className="sr-only">
            {alt}
          </span>
        )}
        {embed ? (
          <p className="embed-note mt-aula-2 text-body text-page-fg-2">{shell.strings.slides.embedNote}</p>
        ) : null}
        <div className="slides-controls mt-aula-3 flex items-center gap-aula-2">
          <button
            type="button"
            className="previous-slide flex h-control w-control shrink-0 cursor-pointer items-center justify-center rounded-round border border-page-line text-title font-semibold text-page-fg hover:bg-page-hover disabled:cursor-default disabled:opacity-40"
            disabled={index === 0}
            aria-label={shell.strings.slides.previous}
            onClick={() => {
              step(-1);
            }}
          >
            ‹
          </button>
          <div
            className="slide-dots flex min-w-0 flex-1 items-center justify-center gap-aula-2"
            data-current-chapter={current.chapter}
          >
            {beforeChapter == null ? null : (
              <span className="slide-chapter-before shrink-0 text-row text-page-fg-2">{beforeChapter}</span>
            )}
            {groups.map((group) => (
              <span
                key={group.chapter}
                className="slide-dots-group"
                data-chapter={group.chapter}
                data-current-group={group.chapter === current.chapter}
              >
                {group.items.map(({ slide, position }) => (
                  <button
                    key={slide.id}
                    type="button"
                    className="slide-dot"
                    data-slide={slide.id}
                    data-state={position < index ? "before" : position === index ? "current" : "after"}
                    aria-label={nameOf(slide)}
                    aria-current={position === index ? true : undefined}
                    onClick={() => {
                      go(position);
                    }}
                  >
                    <span aria-hidden="true" />
                  </button>
                ))}
              </span>
            ))}
            {afterChapter == null ? null : (
              <span className="slide-chapter-after shrink-0 text-row text-page-fg-2">{afterChapter}</span>
            )}
          </div>
          <button
            type="button"
            className="next-slide flex h-control w-control shrink-0 cursor-pointer items-center justify-center rounded-round border border-page-line text-title font-semibold text-page-fg hover:bg-page-hover disabled:cursor-default disabled:opacity-40"
            disabled={index === slides.length - 1}
            aria-label={shell.strings.slides.next}
            onClick={() => {
              step(1);
            }}
          >
            ›
          </button>
        </div>
      </section>
    </div>
  );
}
