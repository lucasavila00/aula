// The screen at the end of a video: the next video, or the message after the last video of the only playlist
// (after-video.ts). It is one component with one layout: over the picture of the player, at the end of the article, and as
// the last slide. It shows nothing when nothing comes after the video, as on the page of an unlisted project.
//
// All of the next video is one link. Its picture is the thumbnail, which the paint worker paints in the pixels of the
// screen, and the background of the picture fills the rest of the screen. The sizes are shares of the box (`cqw`), so a phone
// and a full screen have the same layout. A long title gets a smaller text.
//
// In the player, the screen is there from the start of the last chapter, and CSS shows it while `main` has
// `data-playback="ended"`: a seek hides it.

import { PlayIcon, QueueIcon } from "@phosphor-icons/react";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import type { NextVideo } from "aula-contract";
import { plainClick } from "aula-ui/plain-click";
import { useState } from "react";

import type { Shell } from "../shell.ts";
import { paintNextPicture } from "./next-picture.ts";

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
function sizeOf(next: NextVideo, playlist: string | null | undefined): keyof typeof SIZES {
  if (next.title.length > 90 || (playlist?.length ?? 0) > 40) return "longer";
  return next.title.length > 48 ? "long" : "usual";
}

/** The ring of the keyboard focus: inside the link, above the control bar. */
const FOCUS =
  "outline-none focus-visible:outline-none focus-visible:after:absolute focus-visible:after:inset-x-1.5 focus-visible:after:top-1.5 focus-visible:after:bottom-[calc(var(--bar)_+_6px)] focus-visible:after:rounded-m focus-visible:after:border-3 focus-visible:after:border-solid focus-visible:after:content-['']";

/** The motion of the picture and of the text when the screen comes over the picture of the player. */
const MOTION = {
  player: {
    picture: "group-data-[playback=ended]/main:animate-end-picture motion-reduce:animate-none!",
    text: "group-data-[playback=ended]/main:animate-end-text motion-reduce:animate-none!",
  },
  slides: { picture: "", text: "" },
  article: { picture: "", text: "" },
} as const;

/** The next video: one link with its picture, a play button, its place and its title. */
function Next({
  shell,
  place,
  next,
  number,
  playlist,
}: {
  shell: Pick<Shell, EndScreenShell>;
  place: EndPlace;
  next: NextVideo;
  /** Its number in the playlist. Null: it is of another playlist. */
  number: number | null | undefined;
  /** The title of its playlist, when it is another one. */
  playlist: string | null | undefined;
}) {
  /** A static site opens the video in this page. The page of a host opens a new page, also from a frame. */
  const here = useSelector(shell.side, (side) => side.listing?.pages === true);
  const [color, setColor] = useState<string | null | undefined>(null);
  const [pale, setPale] = useState(false);
  const { picture } = shell;
  const paints = (canvas: HTMLCanvasElement | null | undefined): (() => void) =>
    canvas == null
      ? () => undefined
      : paintNextPicture(picture, canvas, next, (field) => {
          setColor(field.color);
          setPale(field.pale);
        });
  const size = sizeOf(next, playlist);
  return (
    <div
      className={`end-screen ${PLACES[place]}`}
      data-shown={color == null ? undefined : true}
      style={{ background: color ?? "transparent" }}
    >
      <a
        href={next.link}
        target={here ? undefined : "_top"}
        onClick={
          here
            ? plainClick(() => {
                shell.playback.choose(next.player.localId);
              })
            : undefined
        }
        className={`group/next cursor-pointer no-underline ${pale ? "text-stage focus-visible:after:border-accent-fill" : "text-white focus-visible:after:border-focus"} ${CONTENT[place]} ${COLUMNS} ${SIZES[size]} ${FOCUS}`}
      >
        <span className={`block aspect-video overflow-hidden ${MOTION[place].picture}`}>
          <canvas
            ref={paints}
            aria-hidden="true"
            className="block size-full transition-transform duration-350 group-hover/next:scale-[1.025] group-active/next:scale-100 motion-reduce:transition-none"
          />
        </span>
        <span
          className={`grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-[clamp(10px,1.8cqw,22px)] gap-y-[clamp(6px,2cqw,24px)] text-left ${MOTION[place].text}`}
        >
          <span className="grid size-(--go) place-items-center rounded-full bg-accent-fill text-white ring-1 ring-white/20 transition-transform duration-200 group-hover/next:scale-110 group-active/next:scale-94 motion-reduce:transition-none">
            <PlayIcon weight="fill" aria-hidden="true" className="size-[47%]" />
          </span>
          <span
            className={`flex min-w-0 gap-[0.45em] text-(length:--line) leading-[1.3] font-semibold text-balance ${size === "longer" ? "items-start" : "items-center"}`}
          >
            {playlist == null ? null : (
              <QueueIcon weight="bold" aria-hidden="true" className="size-[1.15em] flex-none @max-[480px]/end:hidden" />
            )}
            <span className="min-w-0 wrap-anywhere">{playlist ?? shell.strings.end.next}</span>
          </span>
          <span className="col-span-2 min-w-0 text-(length:--title) leading-[1.2] font-bold tracking-[-0.015em] text-balance wrap-anywhere group-hover/next:underline group-hover/next:decoration-[0.07em] group-hover/next:underline-offset-[0.15em]">
            {number == null ? next.title : `${String(number)}. ${next.title}`}
          </span>
        </span>
      </a>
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

/** What comes after the video of the page, in `place`. */
export function EndScreen({ shell, place }: { shell: Pick<Shell, EndScreenShell>; place: EndPlace }) {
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
    />
  );
}

/** The end screen in the player box. It is there from the last chapter, so its picture is ready at the end. */
export function EndOfPlayer({ shell }: { shell: Pick<Shell, EndScreenShell> }) {
  const { chapter, count } = useSelector(
    shell.side,
    (side) => ({ chapter: side.current.chapter, count: side.chapters.length }),
    { compare: shallow },
  );
  return count > 0 && chapter === count - 1 ? <EndScreen shell={shell} place="player" /> : null;
}
