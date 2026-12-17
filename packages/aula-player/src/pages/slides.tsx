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
// 8 s, `slideMoveShare` of aula-video), and lands settled on the target; across chapters it cuts,
// as the video cuts to a card. The browser only holds the canvas and the navigation: it
// sends the target slide to the engine, and the fragment follows the slide by replace (no
// history entry), so Back leaves the slides. The player hides and pauses here, and `main`
// has `data-view="slides"`. The controls are the carousel's own — Previous/Next and the
// progress dots, grouped by chapter, on one row under the frame, the Left/Right/Home/End
// keys and swipe — never the player's.
//
// The navigation is the app's (`Slides` of src/slides.ts, #1526): this view reads its state,
// gives it the canvas with a ref callback, and calls `go` and `step` from the buttons, the dots
// and the swipe. The keys reach it through the app's one keydown listener of the document. While
// the target's chapter is not painted, the frame carries `aria-busy` and, after the player's own
// indicator delay, the player's loading indicator (below).

import { useParams } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import { useRef } from "react";

import { slideRefs, type SlideRef } from "aula-site";

import { waitText } from "../view.ts";
import type { Capabilities } from "@beff/diy";

import type { SideCapability, SlidesCapability, StringsCapability } from "../shell.ts";

/** A swipe is a touch that moves at least this many pixels sideways on the canvas. */
const SWIPE_PX = 40;

/** What the slides view uses. */
export type SlidesViewCapability = SideCapability | SlidesCapability | StringsCapability;

export function Slides({ capabilities }: { capabilities: Capabilities<SlidesViewCapability> }) {
  const show = capabilities.getSlides();
  const video = useParams({ strict: false }).video;
  const { chapters, paragraphs, chosen } = useSelector(
    capabilities.side,
    (side) => ({ chapters: side.chapters, paragraphs: side.paragraphs, chosen: side.chosen }),
    { compare: shallow },
  );
  const { at, settled, info, waiting, showWaiting } = useSelector(show.state, (now) => now, {
    compare: shallow,
  });
  const ready = video != null && chosen === video && chapters.length > 0 && paragraphs.length === chapters.length;
  const slides = slideRefs(paragraphs.map((paragraph) => paragraph.length));
  const touch = useRef<{ x: number; y: number } | null | undefined>(null);
  const current = slides[Math.min(at, slides.length - 1)] ?? slides[0];
  const { go, step, canvas } = show;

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
  const beforeChapter = groupChapters.filter((chapter) => chapter < current.chapter).at(-1);
  const afterChapter = groupChapters.find((chapter) => chapter > current.chapter);
  return (
    <div className="pr-gutter-right pb-end-6 pl-gutter-left medium:mx-auto medium:w-(--aula-column) medium:px-0 wide:col-start-1 wide:row-start-1 wide:w-full wide:pt-aula-6 wide:pr-aula-6 wide:pl-wide-left">
      <section
        className="slides mx-auto w-full wide:max-w-none"
        aria-label={capabilities.strings.views.slides}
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
              {showWaiting && waiting != null ? waitText({ kind: "draw", chapter: waiting }, capabilities.strings) : ""}
            </p>
          </div>
        </div>
        {alt === "" ? null : (
          <span id="slide-alt" className="sr-only">
            {alt}
          </span>
        )}
        {embed ? (
          <p className="embed-note mt-aula-2 text-body text-page-fg-2">{capabilities.strings.slides.embedNote}</p>
        ) : null}
        <div className="slides-controls mt-aula-3 flex items-center gap-aula-2">
          <button
            type="button"
            className="previous-slide flex h-control w-control shrink-0 cursor-pointer items-center justify-center rounded-round border border-page-line text-title font-semibold text-page-fg hover:bg-page-hover disabled:cursor-default disabled:opacity-40"
            disabled={index === 0}
            aria-label={capabilities.strings.slides.previous}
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
            aria-label={capabilities.strings.slides.next}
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
