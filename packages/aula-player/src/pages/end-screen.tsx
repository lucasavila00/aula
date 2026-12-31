// The screen at the end of a video: the next video, or the message after the last video of the only playlist
// (video-playlist.ts). It is one component with one layout: over the picture of the player, at the end of the article, and as
// the last slide. It shows nothing when nothing comes after the video, as on the page of an unlisted project.
//
// With autoplay on, the screen of the player counts down to the next video (`counted` of ui/state.ts). Play now and the end of
// the countdown open it in the same way as a click on it.
//
// All of the next video is one link. A plain click plays the video in this document, on a static site and in the frame of
// aula-cloud: a browser lets a page play sound only after a click in it. Its picture is the thumbnail, which the paint worker paints in the pixels of the
// screen, and the background of the picture fills the rest of the screen. The sizes are shares of the box (`cqw`), so a phone
// and a full screen have the same layout. A long title gets a smaller text.
//
// In the player, the screen is there from the start of the last chapter, and CSS shows it while `main` has
// `data-playback="ended"`: a seek hides it.

import { PlayIcon, QueueIcon } from "@phosphor-icons/react";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import type { ListedVideo } from "aula-contract";
import { plainClick } from "aula-ui/plain-click";
import { useState } from "react";

import type { Shell } from "../shell.ts";
import { fill } from "../ui-catalog/index.ts";
import { COUNTDOWN } from "../ui/state.ts";
import { EMPTY, type Field, paintNextPicture } from "./next-picture.ts";

/** What the end screen uses. */
export type EndScreenShell = "side" | "strings" | "playback" | "picture";

/** The box of the screen in each place. `--bar` is the height of the control bar, which stays free. `--limit` is the largest
 * width of the picture: its height fits in the box above the bar. The box of the article has the height of its content. */
const PLACES = {
  player:
    "invisible absolute inset-0 z-5 [container:end/size] [--bar:var(--aula-bar-height)] [--limit:calc((100cqh_-_var(--bar)_-_16px)*16/9)] group-data-[playback=ended]/main:data-shown:visible group-data-[playback=ended]/main:data-shown:animate-end-show",
  slides:
    "invisible absolute inset-0 z-1 [container:end/size] [--bar:0px] [--limit:calc((100cqh_-_16px)*16/9)] data-shown:visible data-shown:animate-end-show",
  // As wide as the card of the article, at its end: the margins take the space that the card has around its text.
  article:
    "invisible relative mt-14 -mr-side-right-6 -mb-end-12 -ml-side-left-6 overflow-hidden [container:end/inline-size] [--bar:0px] [--limit:100cqw] data-shown:visible wide:-mb-10 wide:rounded-b-lg upto640:-mx-4 dark:border-t dark:border-kumo-line print:hidden",
} as const;

/** The place of an end screen. */
type EndPlace = keyof typeof PLACES;

/** The place of the content in the box: it fills the box, and the box of the article has its height. */
const CONTENT = {
  player: "absolute inset-0 pb-(--bar)",
  slides: "absolute inset-0",
  article: "relative py-[clamp(16px,3cqw,32px)]",
} as const;

/** The two columns: the picture and the text, in the middle of the box. */
const COLUMNS =
  "grid grid-cols-[var(--pw)_minmax(0,calc(94cqw_-_var(--pw)_-_var(--gap)))] content-center items-center justify-center gap-x-(--gap) font-app";

/** The sizes of the next video, by the length of its texts. `--pw` is the width of the picture, `--title` and `--line` are
 * the text sizes of the title and of the line above it, and `--go` is the play button. The last ones are for a phone. */
const SIZES = {
  usual:
    "[--gap:2.6cqw] [--go:clamp(38px,7cqw,88px)] [--line:clamp(14px,2cqw,26px)] [--pw:min(61cqw,var(--limit))] [--title:clamp(18px,3.9cqw,56px)] @max-[480px]/end:[--gap:6px] @max-[480px]/end:[--pw:min(50cqw,var(--limit))]",
  long: "[--gap:2.6cqw] [--go:clamp(38px,7cqw,88px)] [--line:clamp(14px,2cqw,26px)] [--pw:min(61cqw,var(--limit))] [--title:clamp(13px,2.7cqw,38px)] @max-[480px]/end:[--gap:6px] @max-[480px]/end:[--go:34px] @max-[480px]/end:[--pw:min(46cqw,var(--limit))]",
  longer:
    "[--gap:2.6cqw] [--go:clamp(38px,7cqw,88px)] [--line:clamp(12px,1.75cqw,24px)] [--pw:min(61cqw,var(--limit))] [--title:clamp(12px,2.1cqw,30px)] @max-[480px]/end:[--gap:10px] @max-[480px]/end:[--go:32px] @max-[480px]/end:[--pw:min(36cqw,var(--limit))]",
} as const;

/** The size of the next video `next` with the title `playlist` of its playlist, when it is of another one. */
function sizeOf(next: ListedVideo, playlist: string | null | undefined): keyof typeof SIZES {
  if (next.title.length > 90 || (playlist?.length ?? 0) > 40) return "longer";
  return next.title.length > 48 ? "long" : "usual";
}

/** The link of the next video: a click at any place of the box is a click on it. The ring of the keyboard focus is inside the
 * box, above the control bar. */
const LINK =
  "group/link cursor-pointer text-inherit no-underline outline-none before:absolute before:inset-0 before:content-[''] focus-visible:outline-none focus-visible:after:absolute focus-visible:after:inset-x-1.5 focus-visible:after:top-1.5 focus-visible:after:bottom-[calc(var(--bar)_+_6px)] focus-visible:after:rounded-m focus-visible:after:border-3 focus-visible:after:border-solid focus-visible:after:content-['']";

/** While the countdown runs, a phone has a smaller picture, smaller texts and at most two lines of the title: the buttons fit
 * above the control bar, whose upper edge is over this screen. */
const COUNTS =
  "@max-[480px]/end:content-start! @max-[480px]/end:pt-2 @max-[380px]/end:pt-1 @max-[480px]/end:[--go:26px]! @max-[350px]/end:[--go:20px]! @max-[480px]/end:[--line:12px]! @max-[480px]/end:[--pw:min(38cqw,var(--limit))]!";

/** The buttons of the countdown. Their colours are their own: the background of the screen can have each colour. */
const COUNT_BUTTON =
  "min-h-8 @max-[480px]/end:min-h-7 @max-[350px]/end:min-h-6 cursor-pointer rounded-round border-0 px-[clamp(10px,1.8cqw,22px)] py-1 text-[clamp(12px,1.6cqw,20px)] leading-tight font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-current";

/** The motion of the picture and of the text when the screen comes over the picture of the player. */
const MOTION = {
  player: {
    picture: "group-data-[playback=ended]/main:animate-end-picture motion-reduce:animate-none!",
    text: "group-data-[playback=ended]/main:animate-end-text motion-reduce:animate-none!",
  },
  slides: { picture: "", text: "" },
  article: { picture: "", text: "" },
} as const;

/** The ring around the play button: it fills in the time of the countdown, or in one step for each second with reduced
 * motion. */
function Ring() {
  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      className="absolute -inset-[9%] -rotate-90 fill-none stroke-current [stroke-width:5]"
    >
      <circle cx="50" cy="50" r="47" className="opacity-25" />
      <circle
        cx="50"
        cy="50"
        r="47"
        pathLength="1"
        strokeDasharray="1"
        className="animate-countdown motion-reduce:[animation-timing-function:steps(10)]!"
        style={{ animationDuration: `${String(COUNTDOWN)}s` }}
      />
    </svg>
  );
}

/** The countdown to the next video: the seconds that are left, and how the viewer stops it. */
interface Countdown {
  readonly left: number;
  readonly cancel: () => void;
}

/** The next video: one link with its picture, a play button, its place and its title, and the countdown to it. */
function Next({
  shell,
  place,
  next,
  number,
  playlist,
  countdown,
}: {
  shell: Pick<Shell, EndScreenShell>;
  place: EndPlace;
  next: ListedVideo;
  /** Its number in the playlist. Null: it is of another playlist. */
  number: number | null | undefined;
  /** The title of its playlist, when it is another one. */
  playlist: string | null | undefined;
  countdown: Countdown | null | undefined;
}) {
  const [field, setField] = useState<Field | null | undefined>(null);
  const { picture } = shell;
  const paints = (canvas: HTMLCanvasElement | null | undefined): (() => void) =>
    canvas == null ? () => undefined : paintNextPicture((width) => picture(next, width), canvas, setField);
  const size = sizeOf(next, playlist);
  const counts = countdown != null;
  const { end } = shell.strings;
  const choose = (): void => {
    shell.playback.choose(next.localId);
  };
  // The picture can come late: the countdown shows before it.
  const shown = field ?? (counts ? EMPTY : null);
  return (
    <div
      className={`end-screen ${PLACES[place]}`}
      data-shown={shown == null ? undefined : true}
      style={{ background: shown?.color ?? "transparent" }}
    >
      <div
        className={`group/next ${shown?.pale === true ? "text-stage" : "text-white"} ${CONTENT[place]} ${COLUMNS} ${SIZES[size]} ${counts ? COUNTS : ""}`}
      >
        <span className={`block aspect-video overflow-hidden ${MOTION[place].picture}`}>
          <canvas
            ref={paints}
            aria-hidden="true"
            className="block size-full transition-transform duration-350 group-has-[a:hover]/next:scale-[1.025] group-has-[a:active]/next:scale-100 motion-reduce:transition-none"
          />
        </span>
        <div className="min-w-0 text-left">
          <a
            href={next.link}
            onClick={plainClick(choose)}
            className={`${LINK} ${shown?.pale === true ? "focus-visible:after:border-accent-fill" : "focus-visible:after:border-focus"}`}
          >
            <span
              className={`grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-[clamp(10px,1.8cqw,22px)] gap-y-[clamp(6px,2cqw,24px)] ${counts ? "@max-[480px]/end:gap-y-1! @max-[350px]/end:gap-y-0.5!" : ""} ${MOTION[place].text}`}
            >
              <span className="relative grid size-(--go) place-items-center rounded-full bg-accent-fill text-white ring-1 ring-white/20 transition-transform duration-200 group-hover/link:scale-110 group-active/link:scale-94 motion-reduce:transition-none">
                {counts ? <Ring /> : null}
                <PlayIcon weight="fill" aria-hidden="true" className="size-[47%]" />
              </span>
              <span className="min-w-0 text-(length:--line) leading-[1.3] font-semibold text-balance">
                {countdown != null ? (
                  <span aria-hidden="true" className="block tabular-nums">
                    {fill(end.upNext, { seconds: countdown.left })}
                  </span>
                ) : null}
                {playlist == null ? (
                  <span className={counts ? "sr-only" : ""}>{end.next}</span>
                ) : (
                  <span className={`flex gap-[0.45em] ${size === "longer" ? "items-start" : "items-center"}`}>
                    <QueueIcon
                      weight="bold"
                      aria-hidden="true"
                      className="size-[1.15em] flex-none @max-[480px]/end:hidden"
                    />
                    <span
                      className={`min-w-0 wrap-anywhere ${counts ? "line-clamp-2 @max-[480px]/end:line-clamp-1" : ""}`}
                    >
                      {playlist}
                    </span>
                  </span>
                )}
              </span>
              <span
                className={`col-span-2 min-w-0 text-(length:--title) leading-[1.2] font-bold tracking-[-0.015em] text-balance wrap-anywhere group-hover/link:underline group-hover/link:decoration-[0.07em] group-hover/link:underline-offset-[0.15em] ${counts ? "line-clamp-3 @max-[480px]/end:line-clamp-2 @max-[350px]/end:line-clamp-1 @max-[480px]/end:text-[length:min(var(--title),16px)]" : ""}`}
              >
                {number == null ? next.title : `${String(number)}. ${next.title}`}
              </span>
            </span>
          </a>
          {countdown != null ? (
            <div
              className={`relative mt-[clamp(5px,2.4cqw,28px)] @max-[350px]/end:mt-0.75 flex flex-wrap gap-[clamp(6px,1cqw,12px)] ${MOTION[place].text}`}
            >
              <button
                type="button"
                className={`${COUNT_BUTTON} bg-menu-hover text-white hover:bg-track`}
                onClick={countdown.cancel}
              >
                {end.cancel}
              </button>
              <button
                type="button"
                className={`${COUNT_BUTTON} bg-white text-stage ring-1 ring-black/20 hover:bg-white/85`}
                onClick={choose}
              >
                {end.playNow}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** The drawing of the message: a flag on the last step. */
function Flag() {
  return (
    <svg viewBox="0 0 640 360" aria-hidden="true" className="block size-full">
      <path d="M478 144V26" stroke="#f1ede4" strokeWidth="8" strokeLinecap="round" />
      <path d="M484 30H598L572 63L598 96H484Z" fill="#8ab567" stroke="#a9e07f" strokeWidth="4" strokeLinejoin="round" />
      <g fill="#26406b" stroke="#5b8dd9" strokeWidth="4">
        <rect x="52" y="288" width="84" height="44" rx="7" />
        <rect x="148" y="252" width="84" height="80" rx="7" />
        <rect x="244" y="216" width="84" height="116" rx="7" />
        <rect x="340" y="180" width="84" height="152" rx="7" />
        <rect x="436" y="144" width="84" height="188" rx="7" />
      </g>
    </svg>
  );
}

/** The message after the last video of the only playlist. It has no control: a click on it is a click on the picture of the
 * player. */
function Message({
  shell,
  place,
  playlist,
}: {
  shell: Pick<Shell, EndScreenShell>;
  place: EndPlace;
  playlist: string;
}) {
  const { congratulations, lastOf } = shell.strings.end;
  return (
    <div className={`end-screen pointer-events-none bg-stage ${PLACES[place]}`} data-shown>
      <div
        className={`grid grid-cols-[var(--pw)_fit-content(calc(94cqw_-_var(--pw)_-_var(--gap)))] content-center items-center justify-center gap-x-(--gap) font-app text-white [--gap:2.6cqw] [--pw:min(52cqw,var(--limit))] @max-[480px]/end:[--gap:12px] @max-[480px]/end:[--pw:min(42cqw,var(--limit))] ${CONTENT[place]}`}
      >
        <div className={`aspect-video ${MOTION[place].picture}`}>
          <Flag />
        </div>
        <div className={`min-w-0 text-left ${MOTION[place].text}`}>
          <p className="m-0 text-[clamp(18px,3.9cqw,56px)] leading-[1.15] font-bold tracking-[-0.015em] whitespace-nowrap">
            {congratulations}
          </p>
          <p className="m-0 mt-[clamp(6px,1.3cqw,18px)] text-[clamp(14px,2.1cqw,30px)] leading-[1.4] text-fg-2 wrap-anywhere">
            {lastOf} <strong className="block font-semibold text-white">{playlist}.</strong>
          </p>
        </div>
      </div>
    </div>
  );
}

/** What comes after the video of the page, in `place`, with the countdown to it (null: none runs). */
export function EndScreen({
  shell,
  place,
  countdown,
}: {
  shell: Pick<Shell, EndScreenShell>;
  place: EndPlace;
  countdown?: Countdown | null | undefined;
}) {
  const after = useSelector(shell.side, (side) => side.after);
  if (after == null) return null;
  if (after.type === "end") return <Message shell={shell} place={place} playlist={after.playlist} />;
  const { next } = after;
  return (
    <Next
      key={next.link}
      shell={shell}
      place={place}
      next={next}
      number={after.type === "video" ? after.number : null}
      playlist={after.type === "playlist" ? after.playlist : null}
      countdown={countdown}
    />
  );
}

/** The end screen in the player box, with the countdown. It is there from the last chapter, so its picture is ready at the
 * end. A screen reader reads the countdown one time, when it starts: the text of `aria-live` does not have the seconds that
 * are left. */
export function EndOfPlayer({ shell }: { shell: Pick<Shell, EndScreenShell | "ui"> }) {
  const { chapter, count, after } = useSelector(
    shell.side,
    (side) => ({ chapter: side.current.chapter, count: side.chapters.length, after: side.after }),
    { compare: shallow },
  );
  const left = useSelector(shell.ui.state, (ui) => ui.autoplay.countdown?.left);
  const countdown: Countdown | null | undefined =
    left == null
      ? null
      : {
          left,
          cancel: () => {
            shell.ui.send({ type: "cancel click" });
          },
        };
  const next = left == null || after == null || after.type === "end" ? null : after.next;
  return (
    <>
      <p aria-live="polite" className="sr-only">
        {next == null ? "" : `${fill(shell.strings.end.upNext, { seconds: COUNTDOWN })}: ${next.title}`}
      </p>
      {count > 0 && chapter === count - 1 ? <EndScreen shell={shell} place="player" countdown={countdown} /> : null}
    </>
  );
}
