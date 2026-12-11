// The slides of a video (#1262), a route of the app (#1281): one slide for the title card
// (`#c0`), one for each chapter (`#c<n>`, its card frame, with the chrome) and one for each
// paragraph (`#c<n>p<m>`, the last frame that shows only its picture, `paragraphStillFrame`,
// with its text in a solid bottom band in the same frame, #1311). The page paints one slide at a time, live,
// on its canvas with the render task's sampler and painter (render/render-task.ts): no
// slide picture is made or kept for slides the viewer has not reached, and the site
// writes no slide picture files. There is no new camera or render mechanism: a move between
// two paragraph slides of a chapter paints the sampler frames along the chapter's own
// timeline from one slide's frame to the next ("scrubbed" like the player at a speed, with
// the chapter's existing camera), and lands settled on the target; across chapters it cuts,
// as the video cuts to a card. The browser only holds the canvas and the navigation: it
// sends the target slide to the engine, and the fragment follows the slide by replace (no
// history entry), so Back leaves the slides. The player hides and pauses here, and `main`
// has `data-view="slides"`. The controls are the carousel's own — Previous/Next and the
// progress dots, grouped by chapter, on one row under the frame, the Left/Right/Home/End
// keys and swipe — never the player's.

import { Link, useParams, useRouter, useRouterState } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import { useEffect, useRef, useState } from "react";

import { nextOf, slideOf, slideRefs, type SlideRef } from "@beff/aula-video";

import type { ChapterSlides } from "../build/protocol.ts";
import type { ToSlide } from "../render/protocol.ts";
import { useShell } from "./context.ts";

/** The frames painted between two paragraph slides of a chapter: the sampler frames along
 * the timeline, as the player paints them at a speed. */
const MOVE_STEPS = 24;
/** A swipe is a touch that moves at least this many pixels sideways on the canvas. */
const SWIPE_PX = 40;

/** The paragraph of `data` whose window holds frame `k`, or null before the first. */
function paragraphAtFrame(data: ChapterSlides, k: number): number | null {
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

/** True when the focus is in a link, a button or a field: the carousel keys then do not walk
 * the slides (the link or button keeps its own keys). */
function inControl(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement && target.closest("a, button, input, textarea, select, [contenteditable]") !== null
  );
}

export function Slides() {
  const shell = useShell();
  const router = useRouter();
  const video = useParams({ strict: false }).video;
  const hash = useRouterState({ select: (state) => state.location.hash });
  const revision = useSelector(shell.slides.revision, (now) => now);
  const { chapters, paragraphs, chosen, videos } = useSelector(
    shell.side,
    (side) => ({ chapters: side.chapters, paragraphs: side.paragraphs, chosen: side.chosen, videos: side.videos }),
    { compare: shallow },
  );
  const ready = video !== undefined && chosen === video && chapters.length > 0 && paragraphs.length === chapters.length;
  const slides = slideRefs(paragraphs.map((paragraph) => paragraph.length));
  const [at, setAt] = useState(0);
  const [settled, setSettled] = useState<string | null>(null);
  const [info, setInfo] = useState<{ chapter: number; alts: string[]; embeds: boolean[] } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  /** The canvas given to the render worker (once), and the picture and text it has loaded. */
  const given = useRef<HTMLCanvasElement | null>(null);
  const shown = useRef<{ slide: SlideRef; frame: number; key: string; textKey: string | null } | null>(null);
  /** The number of the last navigation: a stale move paints no more. */
  const move = useRef(0);
  /** The fragment the last navigation replaced the URL with: its own change is no navigation. */
  const replaced = useRef<string | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const current = slides[Math.min(at, slides.length - 1)] ?? slides[0];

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

  /** Paints `target` (settled on its frame), scrubbing along its chapter's timeline from
   * `from` when both are paragraph slides of that chapter. */
  const showSlide = async (target: SlideRef, from: typeof shown.current): Promise<void> => {
    if (video === undefined) return;
    const seq = ++move.current;
    const data = await shell.slides.chapter(video, target.chapter, revision);
    if (seq !== move.current || data === null) return;
    await giveCanvas();
    if (seq !== move.current) return;
    const key = JSON.stringify([revision, video, target.chapter]);
    const frameOf = (slide: SlideRef): number =>
      slide.paragraph === null ? data.cardFrame : (data.frames[slide.paragraph] ?? 0);
    const textOf = (paragraph: number | null): { textKey: string | null; text: Uint8Array<ArrayBuffer> | null } => {
      if (paragraph === null) return { textKey: null, text: null };
      const textKey = JSON.stringify([revision, video, target.chapter, paragraph]);
      // The bytes ride along only when the worker has not loaded this text scene.
      return {
        textKey,
        text: shown.current?.textKey === textKey ? null : ((data.texts[paragraph] ?? null)?.slice() ?? null),
      };
    };
    const send = async (frame: number, paragraph: number | null, first: boolean): Promise<void> => {
      const { textKey, text } = textOf(paragraph);
      await shell.slides.show({
        kind: "show",
        key,
        scene: first && shown.current?.key !== key ? data.scene.slice() : null,
        frame,
        camera: frame,
        chrome: paragraph === null && frame === frameOf(target),
        textKey,
        text: paragraph === null ? null : text,
      } satisfies ToSlide);
      shown.current = { slide: target, frame, key, textKey: paragraph === null ? null : textKey };
    };
    setAt(slides.findIndex((slide) => slide.id === target.id));
    const reduced = canvas.current?.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (
      from !== null &&
      from.slide.chapter === target.chapter &&
      from.slide.paragraph !== null &&
      target.paragraph !== null &&
      reduced !== true
    ) {
      const fromFrame = from.frame;
      const toFrame = frameOf(target);
      for (let step = 1; step <= MOVE_STEPS; step++) {
        if (seq !== move.current) return;
        const k = Math.round(fromFrame + ((toFrame - fromFrame) * step) / MOVE_STEPS);
        const paragraph =
          paragraphAtFrame(data, k) ?? (step * 2 <= MOVE_STEPS ? from.slide.paragraph : target.paragraph);
        await send(k, paragraph, step === 1);
      }
    } else {
      await send(frameOf(target), target.paragraph, true);
    }
    if (seq !== move.current) return;
    setSettled(target.id);
    setInfo({ chapter: target.chapter, alts: data.alts, embeds: data.embeds });
    shell.settled();
  };

  /** Goes to slide `index`: the fragment follows by replace, and the engine moves there. */
  const go = (index: number): void => {
    const target = slides[Math.min(Math.max(index, 0), slides.length - 1)];
    if (target === undefined || target.id === shown.current?.slide.id) return;
    replaced.current = target.id;
    void router.navigate({
      to: "/$video/slides/",
      params: { video: video ?? "" },
      hash: target.id,
      replace: true,
    });
    void showSlide(target, shown.current);
  };

  // The slide of the URL: on a cold load it lands settled (nothing shown yet, so no move);
  // a change of the fragment from outside (a Chapters link, Back and Forward) navigates
  // there. The fragment this view replaced the URL with is its own navigation, already run.
  const hashId = hash.startsWith("#") ? hash.slice(1) : hash;
  useEffect(() => {
    if (!ready || video === undefined) return;
    const target = slideOf(slides, hashId === "" ? "c0" : hashId);
    if (target.id === shown.current?.slide.id) return;
    if (replaced.current === target.id) {
      replaced.current = null;
      return;
    }
    void showSlide(target, shown.current);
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

  // Left, Right, Home and End walk the slides when the focus is not in a link or a button.
  useEffect(() => {
    const view = shell.main.ownerDocument.defaultView;
    if (!ready || view === null) return undefined;
    const key = (event: KeyboardEvent): void => {
      if (inControl(event.target)) return;
      const index = slides.findIndex((slide) => slide.id === shown.current?.slide.id);
      if (event.key === "ArrowLeft") go(index - 1);
      else if (event.key === "ArrowRight") go(index + 1);
      else if (event.key === "Home") go(0);
      else if (event.key === "End") go(slides.length - 1);
      else return;
      event.preventDefault();
    };
    view.addEventListener("keydown", key);
    return () => {
      view.removeEventListener("keydown", key);
    };
  });

  if (!ready || video === undefined || current === undefined) return null;
  const title = chapters[0]?.title ?? "";
  const here = info !== null && info.chapter === current.chapter ? info : null;
  const alt = current.paragraph === null ? "" : (here?.alts[current.paragraph] ?? "");
  const name =
    current.paragraph === null
      ? (chapters[current.chapter]?.title ?? title)
      : (paragraphs[current.chapter]?.[current.paragraph] ?? "");
  const index = slides.findIndex((slide) => slide.id === current.id);
  const next = nextOf(
    videos ?? [],
    (videos ?? []).findIndex((one) => one.id === video),
  );
  const embed = current.paragraph === null ? false : (here?.embeds[current.paragraph] ?? false);
  /** The name of a slide for assistive tools: its chapter title, or its paragraph text. */
  const nameOf = (slide: SlideRef): string =>
    slide.paragraph === null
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
        aria-label="Slides"
        data-slide={current.id}
        data-settled={settled ?? ""}
        onPointerDown={(event) => {
          if (event.pointerType === "touch") touch.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={(event) => {
          const from = touch.current;
          touch.current = null;
          if (from === null || event.pointerType !== "touch") return;
          const dx = event.clientX - from.x;
          if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(event.clientY - from.y)) return;
          go(index + (dx < 0 ? 1 : -1));
        }}
      >
        <div className="slides-frame mt-aula-3 touch-none">
          <canvas
            ref={canvas}
            role="img"
            aria-label={name}
            aria-describedby={alt === "" ? undefined : "slide-alt"}
            className="block size-full"
          />
        </div>
        {alt === "" ? null : (
          <span id="slide-alt" className="sr-only">
            {alt}
          </span>
        )}
        {embed ? (
          <p className="embed-note mt-aula-2 text-body text-page-fg-2">
            This paragraph has a clip in the video. The clip is not in the slides.
          </p>
        ) : null}
        <div className="slides-controls mt-aula-3 flex items-center gap-aula-2">
          <button
            type="button"
            className="previous-slide flex h-control w-control shrink-0 cursor-pointer items-center justify-center rounded-round border border-page-line text-title font-semibold text-page-fg hover:bg-page-hover disabled:cursor-default disabled:opacity-40"
            disabled={index === 0}
            aria-label="Previous slide"
            onClick={() => {
              go(index - 1);
            }}
          >
            ‹
          </button>
          <div
            className="slide-dots flex min-w-0 flex-1 items-center justify-center gap-aula-2"
            data-current-chapter={current.chapter}
          >
            {beforeChapter === null ? null : (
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
            {afterChapter === null ? null : (
              <span className="slide-chapter-after shrink-0 text-row text-page-fg-2">{afterChapter}</span>
            )}
          </div>
          {index === slides.length - 1 && next !== null ? (
            <Link
              to="/$video/slides/"
              params={{ video: next.video.id }}
              aria-label={next.label}
              className="next-video flex h-control w-control shrink-0 items-center justify-center rounded-round border border-page-line text-title font-semibold text-page-fg no-underline hover:bg-page-hover"
            >
              ›
            </Link>
          ) : (
            <button
              type="button"
              className="next-slide flex h-control w-control shrink-0 cursor-pointer items-center justify-center rounded-round border border-page-line text-title font-semibold text-page-fg hover:bg-page-hover disabled:cursor-default disabled:opacity-40"
              disabled={index === slides.length - 1}
              aria-label="Next slide"
              onClick={() => {
                go(index + 1);
              }}
            >
              ›
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
