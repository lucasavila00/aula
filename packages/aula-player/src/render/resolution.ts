// The size of the picture that Auto chooses (docs/adr/73-a-slow-computer-gets-fewer-pixels.md): all its rules, with plain
// numbers. Auto counts the pictures that the paint worker finished in each second of play. When they are too few for 5
// seconds, the picture gets half the width and half the height. When this did not help, the pixels were not the cause: it
// gets all of them again.

/** The milliseconds of a second. */
const SECOND = 1000;
/** The seconds that Auto looks at before a change, and after it. */
const SECONDS = 5;
/** The pictures of a second are too few below this share of the goal, as in `pace` (client.ts). */
const ENOUGH = 0.8;
/** The most pictures that the goal asks for: more are not worth a softer picture. */
const MOST = 120;
/** A change helped when the pictures of a second are this many times those before it. `pace` gives a picture at each
 * refresh, each second or each third one, so a real gain is larger. */
const HELPED = 1.25;
/** The shorter side of the smallest stage that gets a smaller picture, in pixels: the picture then has 540 or more. */
const SMALLEST = 1080;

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
  share(): 1 | 0.5;
  /** Counts one animation frame of the page. */
  frame(now: AutoFrame): void;
}

export function autoResolution(side: number): Auto {
  let share: 1 | 0.5 = 1;
  /** The most animation frames that the page had in a second. A browser that is late gives fewer of them, so one second
   * alone does not say what the screen can show. */
  let best = 0;
  /** The pictures of each of the last counted seconds. */
  let rates: number[] = [];
  /** The pictures of a second before the change to a smaller picture, while Auto looks if the change helps. */
  let before: number | null | undefined = null;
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
  const change = (to: 1 | 0.5): void => {
    share = to;
    rates = [];
    restart();
  };

  /** Takes a counted second with `rate` pictures. */
  const count = (rate: number): void => {
    const enough = ENOUGH * Math.min(best, MOST);
    rates = [...rates.slice(1 - SECONDS), rate];
    if (rates.length < SECONDS) return;
    const mean = rates.reduce((sum, one) => sum + one, 0) / SECONDS;
    if (before != null) {
      const helped = mean >= enough || mean >= HELPED * before;
      before = null;
      if (helped) return;
      held = true;
      // The browser can have a new limit, for example to save the battery.
      best = 0;
      change(1);
    } else if (share === 1 && rates.every((one) => one < enough)) {
      before = mean;
      change(0.5);
    }
  };

  return {
    share: () => share,
    frame: ({ time, pictures, plays, works, chapter: now }) => {
      if (now !== chapter) {
        chapter = now;
        held = false;
        // The seconds before the change were of another chapter.
        if (before != null) share = 1;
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
        const counts = plays && !first && !second.works && !held && side >= SMALLEST;
        first = false;
        const rate = (pictures - second.pictures) * each;
        if (counts) count(rate);
      }
      second = { start: time, frames: 0, pictures, works };
    },
  };
}
