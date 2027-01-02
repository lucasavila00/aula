// The page's side of the render task (render-task.ts): each message is a call of the paint worker. The page asks for a
// picture at each refresh of the screen, at the time that the viewer hears when it is on the screen.
//
// When a paint needs more than one refresh (a 4K stage, a slow computer), the page asks for a picture at every second
// refresh, or every third (`pace`). So the time between two pictures stays the same, and the movement is regular. Down to
// about 30 pictures a second, this is all that a slow computer changes. Below that, Auto makes the picture smaller too
// (resolution.ts).
//
// A picture never waits for the one before it: its time would be too old when it shows.
//
// A slide frame is a call of the same worker.

import type { Capabilities } from "@beff/diy";
import type { RunStorageCapability } from "aula-engine";
import type { ClockCapability } from "aula-engine/capability";

import type { PageAssetsCapability, PageCapability, ThreadCapability } from "../capabilities.ts";
import { getPaintWorkerMemoized } from "../workers/page-workers.ts";
import type { CaptionPicture, Prepared, ToCaption, ToRender, ToSlide } from "./protocol.ts";

/** What the paint worker of the page uses. */
type PaintCapabilities = Capabilities<
  ClockCapability | PageAssetsCapability | PageCapability | RunStorageCapability | ThreadCapability
>;

/** The part of the render task that the page uses (view.ts). */
export interface RenderLike {
  /** Gives `message` to the render task. Its buffers, canvas and bitmaps move. The answer is the one of `ToRender`. */
  post(message: Exclude<ToRender, { kind: "show" }>): Promise<Prepared | null | undefined>;
  /** The picture of a caption, or nothing when the worker does not have its chapter. */
  caption(message: ToCaption): Promise<CaptionPicture | null | undefined>;
  /** Asks for the picture of `message`. False: a picture paints, or this refresh of the screen has no picture (`pace`).
   * The page asks again at the next refresh, with the time of that refresh. */
  show(message: Extract<ToRender, { kind: "show" }>): boolean;
  /** At the animation frame of time `time` (milliseconds): the seconds until the picture that the
   * page asks for now is on the screen (`screenDelay`). */
  ahead(time: number): number;
  /** The pictures that the worker finished until now. */
  pictures(): number;
  /** The worker did not answer each `post` yet: a scene or its bitmaps are not all there. */
  busy(): boolean;
}

/** The most that `screenDelay` moves at one animation frame, as a share of what it follows: one late
 * frame moves the picture by less than a frame, so the picture does not jump or go back. */
const STEP = 1 / 20;

/** `from`, nearer to `to`: by `most` or less. */
const toward = (from: number, to: number, most: number): number => from + Math.min(Math.max(to - from, -most), most);

/** The last paints that `pace` looks at. */
const PAINTS = 32;
/** The refreshes that these paints were late, together, that lower the rate: the screen then gets less than 80% of the
 * pictures. One paint counts for `MOST` or less, so one long stop does not lower it. */
const LATE = 8;
const MOST = 4;
/** The milliseconds until a lower rate tries the higher one again: two times as long after each try that fails. */
const FIRST_TRY = 1000;
const LAST_TRY = 60_000;

/** The refreshes of the screen for each picture. A computer that is too slow for each refresh gets a lower rate, which
 * is regular. */
function pace() {
  let every = 1;
  /** The refreshes that each of the last paints was late. */
  let late: number[] = [];
  /** The time of the last change of the rate, and the time from it to the next try. */
  let changed = 0;
  let wait = FIRST_TRY;
  /** The last change was a try of a higher rate. */
  let tried = false;
  return {
    every: () => every,
    /** A paint ended in `refreshes` refreshes, at the animation frame of time `time`. */
    painted: (refreshes: number, time: number): void => {
      late = [...late.slice(1 - PAINTS), Math.min(Math.max(refreshes - every, 0), MOST)];
      const slower = late.reduce((sum, one) => sum + one, 0) >= LATE;
      if (!slower && (every === 1 || time - changed < wait)) return;
      every += slower ? 1 : -1;
      if (slower && tried) wait = Math.min(wait * 2, LAST_TRY);
      tried = !slower;
      changed = time;
      late = [];
    },
  };
}

/** The delay from the animation frame that asks for a picture to the screen, measured while the page
 * runs. The browser takes the canvas of the worker at the first refresh of the screen after its
 * paint, and that picture is on the screen at the next refresh. So the delay is the refreshes until
 * the paint ends, and one more. */
function screenDelay() {
  /** The animation frames of the page until now, and the time of the last one. */
  let frames = 0;
  let last: number | null | undefined = null;
  /** The milliseconds between two refreshes of the screen: a screen of 60 Hz until the page measures more.
   * The first measured time does not count more than each other one: a page that loads, or a hidden
   * tab that comes back, can have a long one. */
  let interval = 1000 / 60;
  /** The refreshes from the question for a picture to the end of its paint: a paint ends before the
   * next refresh until the page measures more. */
  let refreshes = 1;
  return {
    /** The animation frame now: a picture that the page asks for has this number. */
    frame: () => frames,
    /** The time of the animation frame now, in milliseconds. */
    time: () => last ?? 0,
    /** A paint ended in `count` refreshes. */
    painted: (count: number): void => {
      refreshes = toward(refreshes, count, STEP);
    },
    /** The animation frame of time `time`: the seconds from it to the screen. */
    next: (time: number): number => {
      if (last != null) interval = toward(interval, time - last, interval * STEP);
      last = time;
      frames += 1;
      return ((refreshes + 1) * interval) / 1000;
    },
  };
}

/** The render task on `run` and `caption`, two calls of the paint worker. */
function renderClient(
  run: (message: ToRender) => Promise<Prepared | null | undefined>,
  caption: RenderLike["caption"],
): RenderLike {
  /** A picture paints now. */
  let painting = false;
  /** The animation frame of the last picture. */
  let asked = -Infinity;
  const delay = screenDelay();
  let rate = pace();
  let pictures = 0;
  /** The messages of `post` with no answer yet. */
  let posts = 0;
  const paint = async (message: ToRender): Promise<void> => {
    painting = true;
    asked = delay.frame();
    await run(message);
    const refreshes = delay.frame() - asked + 1;
    delay.painted(refreshes);
    rate.painted(refreshes, delay.time());
    pictures += 1;
    painting = false;
  };
  return {
    post: async (message) => {
      // A picture of another size takes another time: the page asks for one at each refresh again.
      if (message.kind === "size") rate = pace();
      posts += 1;
      const answer = await run(message);
      posts -= 1;
      return answer;
    },
    caption,
    show(message) {
      if (painting || delay.frame() - asked < rate.every()) return false;
      void paint(message);
      return true;
    },
    ahead: delay.next,
    pictures: () => pictures,
    busy: () => posts > 0,
  };
}

/** The render task of the paint worker. */
export function pageRenderer(capabilities: PaintCapabilities): RenderLike {
  const worker = getPaintWorkerMemoized(capabilities);
  return renderClient(
    (message) => worker.call("take", message),
    (message) => worker.call("caption", message),
  );
}

/** Gives `message` to the slide task (#1262): it paints one slide frame live
 * on the slides page's canvas, with the sampler module of the render task. */
export const paintSlide = (capabilities: PaintCapabilities, message: ToSlide): Promise<void> =>
  getPaintWorkerMemoized(capabilities).call("slide", message);
