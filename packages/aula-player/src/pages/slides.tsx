// The slides of a video, a route of the app: one slide for the title card (`c0`), one for each
// chapter (`c<n>`, its card frame) and one for each paragraph (`c<n>p<m>`, the
// last frame that shows only its picture, the still of the engine's `paragraphs`, with its text
// in a solid bottom band in the same frame). The page paints one slide at a time, live,
// on its canvas with the render task's sampler and painter (render/render-task.ts): no
// slide picture is made or kept for slides the viewer has not reached, and the site
// writes no slide picture files. There is no new way to move or paint: a move between
// two paragraph slides of a chapter paints the sampler frames along the chapter's own
// timeline from one slide's frame to the next (with the chapter's existing ambient motion), timed by
// the clock on one smooth curve (#1350: 90 % of the way at 0.6 s, a long tail, settled at
// 8 s, `slideMoveShare` of aula-video), and lands settled on the target; across chapters it cuts,
// as the video cuts to a card. The browser only holds the canvas and the navigation: it
// sends the target slide to the engine. The open slide is the state of the page, and the URL does not
// change with it (ADR 48), so Back leaves the slides. The player hides and pauses here, and `main`
// has `data-view="slides"`. The controls are the carousel's own — Previous/Next and the
// progress dots, grouped by chapter, on one row under the frame, the Left/Right/Home/End
// keys and swipe — never the player's. After the last slide, the end screen (end-screen.tsx) is one more slide, with its
// own dot.
//
// The navigation is the app's (`Slides` of src/slides.ts, #1526): this view reads its state,
// gives it the canvas with a ref callback, and calls `go` and `step` from the buttons, the dots
// and the swipe. The keys reach it through the app's one keydown listener of the document. While
// the target's chapter is not painted, the frame carries `aria-busy` and, after the player's own
// indicator delay, the player's loading indicator (below).

import { useParams } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import { Button } from "@cloudflare/kumo";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useRef } from "react";

import { PAGE_PART } from "../focus.ts";
import { SLIDES, SLIDES_BUTTONS, SLIDES_FRAME, SLIDES_PLACE } from "../layout.ts";
import { END_SLIDE, type SlideRef, slidesOf } from "../slide-list.ts";

import { waitText } from "../view.ts";
import { EndScreen, type EndScreenShell } from "./end-screen.tsx";

import type { Shell } from "../shell.ts";

/** A swipe is a touch that moves at least this many pixels sideways on the canvas. */
const SWIPE_PX = 40;

/** What the slides view uses. */
export type SlidesViewShell = "side" | "slides" | "strings" | EndScreenShell;

export function Slides({ shell }: { shell: Pick<Shell, SlidesViewShell> }) {
  const show = shell.slides();
  const video = useParams({ strict: false }).video;
  const { chapters, paragraphs, chosen, after } = useSelector(
    shell.side,
    (side) => ({ chapters: side.chapters, paragraphs: side.paragraphs, chosen: side.chosen, after: side.after }),
    { compare: shallow },
  );
  const { at, settled, info, waiting, showWaiting } = useSelector(show.state, (now) => now, {
    compare: shallow,
  });
  const ready = video != null && chosen === video && chapters.length > 0 && paragraphs.length === chapters.length;
  const slides = slidesOf({ paragraphs, after });
  const touch = useRef<{ x: number; y: number } | null | undefined>(null);
  const current = slides[Math.min(at, slides.length - 1)] ?? slides[0];
  const { go, step, canvas } = show;

  if (!ready || video == null || current == null) return null;
  const title = chapters[0]?.title ?? "";
  const here = info != null && info.chapter === current.chapter ? info : null;
  const paragraph = current.paragraph == null ? null : here?.paragraphs[current.paragraph];
  const alt = paragraph?.alt ?? "";
  const ended = current.id === END_SLIDE;
  const name =
    current.paragraph == null
      ? (chapters[current.chapter]?.title ?? title)
      : (paragraphs[current.chapter]?.[current.paragraph] ?? "");
  const index = slides.findIndex((slide) => slide.id === current.id);
  const embed = paragraph?.embed ?? false;
  /** The name of the end screen: the title of the next video, or the message. */
  const endName =
    after == null || after.type === "end"
      ? shell.strings.end.congratulations
      : `${shell.strings.end.next}: ${after.next.title}`;
  /** The name of a slide for assistive tools: its chapter title, or its paragraph text. */
  const nameOf = (slide: SlideRef): string => {
    if (slide.id === END_SLIDE) return endName;
    return slide.paragraph == null
      ? (chapters[slide.chapter]?.title ?? title)
      : (paragraphs[slide.chapter]?.[slide.paragraph] ?? "");
  };
  /** The group of the dot of a slide: its chapter. The end screen has its own group after the last chapter. */
  const groupOf = (slide: SlideRef): number => (slide.id === END_SLIDE ? chapters.length : slide.chapter);
  const currentAt = groupOf(current);
  // The dots, grouped by chapter in slide order.
  const groups: { chapter: number; items: { slide: SlideRef; position: number }[] }[] = [];
  slides.forEach((slide, position) => {
    const group = groups.find((one) => one.chapter === groupOf(slide));
    if (group) group.items.push({ slide, position });
    else groups.push({ chapter: groupOf(slide), items: [{ slide, position }] });
  });
  // On a phone only the current chapter's dots show, flanked by the numbers of the chapter
  // before and the chapter after it.
  const groupChapters = groups.map((group) => group.chapter);
  const beforeChapter = groupChapters.filter((chapter) => chapter < currentAt).at(-1);
  const afterChapter = groupChapters.find((chapter) => chapter > currentAt && chapter < chapters.length);
  return (
    <div className={`${SLIDES_PLACE} ${PAGE_PART}`}>
      <section
        // The slides take the focus from their tab, for the keys (slides.ts), and show no ring: they are no stop of Tab.
        className={`slides focus-visible:outline-none ${SLIDES}`}
        tabIndex={-1}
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
        <div className={`slides-frame ${SLIDES_FRAME}`} aria-busy={waiting == null ? undefined : true}>
          <canvas
            ref={canvas}
            role="img"
            aria-hidden={ended ? true : undefined}
            aria-label={name}
            aria-describedby={alt === "" ? undefined : "slide-alt"}
            className="block size-full"
          />
          {ended ? <EndScreen shell={shell} place="slides" /> : null}
          {/* The player's loading indicator (#1324): the same `.waits` box, `.busy` status
              line and ring as the player's, in the middle of the frame while the
              target's chapter draws. Empty — and hidden — when nothing waits, or the wait
              has not passed the player's delay yet. */}
          <div className="waits absolute left-1/2 top-1/2 z-2 flex w-max max-w-[92%] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-aula-2 pointer-events-none">
            <p
              className="busy m-0 flex items-center gap-aula-2 rounded-round bg-caption-bg px-aula-3 py-aula-2 text-center text-[0.9rem] text-fg pointer-events-none empty:hidden before:flex-none before:size-[0.9rem] before:rounded-full before:border-2 before:border-solid before:border-t-fg before:border-r-fg before:border-b-track before:border-l-track before:content-[''] before:animate-ring motion-reduce:before:animate-none data-[wait=failed]:before:hidden"
              role="status"
              aria-live="polite"
            >
              {showWaiting && waiting != null ? waitText({ kind: "picture", chapter: waiting }, shell.strings) : ""}
            </p>
          </div>
        </div>
        {ended || alt === "" ? null : (
          <span id="slide-alt" className="sr-only">
            {alt}
          </span>
        )}
        {embed && !ended ? (
          <p className="embed-note m-0 text-kumo-subtle max-medium:px-4">{shell.strings.slides.embedNote}</p>
        ) : null}
        <div className={`slides-controls ${SLIDES_BUTTONS}`}>
          <Button
            variant="secondary"
            shape="square"
            icon={<CaretLeftIcon aria-hidden="true" className="size-4" />}
            className="previous-slide max-wide:size-11"
            disabled={index === 0}
            aria-label={shell.strings.slides.previous}
            onClick={() => {
              step(-1);
            }}
          />
          <div
            className="slide-dots flex min-w-0 flex-1 items-center justify-center gap-aula-2"
            data-current-chapter={current.chapter}
          >
            {beforeChapter == null ? null : (
              <span className="slide-chapter-before hidden shrink-0 text-kumo-subtle tabular-nums max-medium:block">
                {beforeChapter}
              </span>
            )}
            {groups.map((group, groupIndex) => {
              const currentGroup = group.chapter === currentAt;
              return (
                <span
                  key={group.chapter}
                  className={`slide-dots-group flex flex-initial items-center ${
                    groupIndex > 0 ? "ml-aula-2" : ""
                  } ${currentGroup ? "max-medium:min-w-0 max-medium:flex-[1_1_auto] max-medium:justify-center" : "max-medium:hidden"}`}
                  data-chapter={group.chapter}
                  data-current-group={currentGroup}
                >
                  {group.items.map(({ slide, position }) => {
                    const state = position < index ? "before" : position === index ? "current" : "after";
                    return (
                      <button
                        key={slide.id}
                        type="button"
                        className={`slide-dot group flex h-control min-w-2.5 flex-[0_1_20px] cursor-pointer items-center justify-center border-0 bg-transparent p-0 ${
                          currentGroup ? "max-medium:max-w-6 max-medium:min-w-3 max-medium:flex-[1_1_0]" : ""
                        }`}
                        data-slide={slide.id}
                        data-state={state}
                        aria-label={nameOf(slide)}
                        aria-current={position === index ? true : undefined}
                        onClick={() => {
                          go(position);
                        }}
                      >
                        <span
                          aria-hidden="true"
                          className={`rounded-full group-hover:opacity-100 ${
                            state === "current"
                              ? "h-3 w-3 bg-accent opacity-100"
                              : state === "before"
                                ? "h-2 w-2 bg-accent opacity-100"
                                : "h-2 w-2 bg-page-fg-2 opacity-45"
                          }`}
                        />
                      </button>
                    );
                  })}
                </span>
              );
            })}
            {afterChapter == null ? null : (
              <span className="slide-chapter-after hidden shrink-0 text-kumo-subtle tabular-nums max-medium:block">
                {afterChapter}
              </span>
            )}
          </div>
          <Button
            variant="secondary"
            shape="square"
            icon={<CaretRightIcon aria-hidden="true" className="size-4" />}
            className="next-slide max-wide:size-11"
            disabled={index === slides.length - 1}
            aria-label={shell.strings.slides.next}
            onClick={() => {
              step(1);
            }}
          />
        </div>
      </section>
    </div>
  );
}
