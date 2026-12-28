// The size of the picture that Auto chooses (docs/adr/73-a-slow-computer-gets-fewer-pixels.md): all its rules, with plain
// numbers. A slow computer first gets fewer pictures, down to 30 a second (`pace` in client.ts), and the picture keeps all
// its pixels. Auto counts the pictures that the paint worker finished in each second of play. When they are fewer than
// that for 5 seconds, the picture gets the next smaller size of `SIZES`. When the smallest one did not help, the pixels
// were not the cause: the picture gets the size that it had before.

/** The milliseconds of a second. */
const SECOND = 1000;
/** The seconds that Auto looks at before a change, and after it. */
const SECONDS = 5;
/** The pictures of a second that Auto wants. A softer picture is not worth more of them. */
const GOAL = 30;
/** The pictures of a second are too few below this share of the goal. `pace` gives a picture at each whole number of
 * refreshes. So about 30 a second are 27.5 at 165 Hz and 28.8 at 144 Hz, and they are enough. The next step of a slower
 * computer is 20 to 25, and too few. */
const ENOUGH = 0.87;
/** The sizes of the picture, as shares of the width and of the height of the stage. */
const SIZES = [1, 0.75, 0.5] as const;
type Size = (typeof SIZES)[number];
/** The smallest size helped when the pictures of a second are this many times those before the first change. A picture
 * that needs 4 refreshes and not 5 helps (1.25 times), and one that needs 5 and not 6 does not (1.2 times). */
const HELPED = 1.22;
/** The fewest pixels on the shorter side of a smaller picture. */
const SMALLEST = 540;

/** What Auto reads at an animation frame. */
export interface AutoFrame {
  /** The time of the frame, in milliseconds. */
  time: number;
  /** The pictures that the worker finished until now. */
  pictures: number;
  /** The video plays, and the player shows. */
  plays: boolean;
  /** Files load, or the voice speaks: the computer has other work for a short time. */
  works: boolean;
  /** The chapter at the position. */
  chapter: number;
}

/** Auto for one video on a stage whose shorter side has `side` pixels. */
export interface Auto {
  /** The share of the width and of the height of the stage that the picture has now. */
  share(): Size;
  /** Counts one animation frame of the page. */
  frame(now: AutoFrame): void;
}

export function autoResolution(side: number): Auto {
  let share: Size = 1;
  /** The most animation frames that the page had in a second. A browser that is late gives fewer of them, so one second
   * alone does not say what the screen can show. */
  let best = 0;
  /** The pictures of each of the last counted seconds. */
  let rates: number[] = [];
  /** The size before the first change and its pictures of a second, while Auto looks if a smaller picture helps. */
  let before: { size: Size; pictures: number } | null | undefined = null;
  /** A smaller picture did not help in this chapter. */
  let held = false;
  let chapter: number | null | undefined = null;
  let played = false;
  let last = 0;
  /** The second that runs: its start, its animation frames, and the pictures at its start. */
  let second: { start: number; frames: number; pictures: number; works: boolean } | null | undefined = null;
  /** The second that runs is the first one after a change. It does not count. */
  let first = true;

  /** A new second starts, and it does not count. */
  const restart = (): void => {
    second = null;
    first = true;
  };
  const change = (to: Size): void => {
    share = to;
    rates = [];
    restart();
  };

  /** Takes a counted second with `rate` pictures. */
  const count = (rate: number): void => {
    const enough = ENOUGH * Math.min(best, GOAL);
    rates = [...rates.slice(1 - SECONDS), rate];
    if (rates.length < SECONDS) return;
    const mean = rates.reduce((sum, one) => sum + one, 0) / SECONDS;
    if (before == null ? rates.some((one) => one >= enough) : mean >= enough) {
      before = null;
      return;
    }
    const smaller = SIZES.find((size) => size < share && size * side >= SMALLEST);
    if (smaller != null) {
      before ??= { size: share, pictures: mean };
      change(smaller);
    } else if (before != null) {
      const { size, pictures } = before;
      before = null;
      if (mean >= HELPED * pictures) return;
      held = true;
      // The browser can have a new limit, for example to save the battery.
      best = 0;
      change(size);
    }
  };

  return {
    share: () => share,
    frame: ({ time, pictures, plays, works, chapter: now }) => {
      if (now !== chapter) {
        chapter = now;
        held = false;
        // The seconds before the change were of another chapter.
        if (before != null) share = before.size;
        before = null;
        rates = [];
        restart();
      } else if (plays !== played || time - last >= SECOND) {
        if (before == null) rates = [];
        restart();
      }
      played = plays;
      last = time;
      if (second != null) {
        second.frames += 1;
        second.works ||= works;
        const passed = time - second.start;
        if (passed < SECOND) return;
        const each = SECOND / passed;
        best = Math.max(best, second.frames * each);
        const counts = plays && !first && !second.works && !held;
        first = false;
        const rate = (pictures - second.pictures) * each;
        if (counts) count(rate);
      }
      second = { start: time, frames: 0, pictures, works };
    },
  };
}
