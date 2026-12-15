import type { Voice } from "@beff/aula";
import type { Measure, VoicePace, TimelineChapter } from "aula-site";
import { describe, expect, test } from "vitest";

import { type Event, type Facts, IDLE, next, position, type Progress, type State, type Wait } from "../src/playback.ts";
import { type Known, WATCH, type Watch, watch } from "../src/slow-voice.ts";

/** Six measures of 3 s of speech, with ids from `from`: each took `ratio` times its length, and its
 * aula-voice reference `reference` times its length. */
const measuresOf = (ratio: number, reference: number, from: number, count: number): Measure[] =>
  Array.from({ length: count }, (_, i) => ({
    id: from + i,
    work: ratio * 3,
    seconds: 3,
    reference: { work: reference * 3, seconds: 3 },
  }));

/** The six measures of ids 1 to 6 that took `ratio` times their length, and aula-voice 0.05. */
const measures = (ratio: number): Measure[] => measuresOf(ratio, 0.05, 1, 6);

/** The world of the player, with the true case by default: a Phonon voice on 1 worker at speed 1,
 * the page visible, 6 measures with `work = 2 × seconds` and `reference.work = 0.05 ×
 * reference.seconds`, the first 60 s ready, and the chapter after them (30 s) waits for its
 * speech. The states come from `next`, and the detector sees each step. */
class World {
  state: State = IDLE;
  watching: Watch = WATCH;
  slows: Voice[] = [];
  now = 0;
  played = 0;
  /** The end of the ready part from the start. */
  end = 60;
  chapters: TimelineChapter[] = [
    { title: "", start: 0 },
    { title: "", start: 60 },
  ];
  duration = 90;
  wait: Wait = { kind: "speak", chapter: 1, done: 2, total: 6 };
  stems: Progress | null | undefined = null;
  clock = true;
  voice: Voice | null | undefined = "phonon/zoey";
  pace: VoicePace | null | undefined = { workers: 1, cues: measures(2) };
  speed = 1;

  facts(): Facts {
    return {
      now: this.now,
      played: this.played,
      clock: this.clock,
      chapters: this.chapters,
      duration: this.duration,
      last: false,
      failed: false,
      stems: this.stems,
      ready: (from) => (from < this.end ? this.end : from),
      wait: () => this.wait,
    };
  }

  known(): Known {
    const facts = this.facts();
    return { ...facts, speed: this.speed, voice: this.voice, pace: this.pace };
  }

  /** Sends the event that `make` gives to `next`, and the step to the detector. */
  send(make: (facts: Facts) => Event): void {
    const before = this.state;
    const event = make(this.facts());
    this.state = next(before, event);
    const seen = watch(this.watching, { type: "step", before, event, after: this.state, known: this.known() });
    this.watching = seen.state;
    if (seen.slow != null) this.slows.push(seen.slow);
    this.played = position(this.state, this.played);
  }

  visible(visible: boolean): void {
    this.watching = watch(this.watching, { type: "visible", visible, pace: this.pace }).state;
  }

  /** The viewer chooses the video, and it plays. */
  start(): this {
    this.send((facts) => ({ type: "choose", play: true, facts }));
    return this;
  }

  /** The clock runs `seconds`, with a frame at each 0.5 s. */
  run(seconds: number): this {
    for (let left = seconds; left > 1e-9; left -= 0.5) {
      this.now += 0.5;
      if (this.state.kind === "playing") this.played += 0.5 * this.speed;
      this.send((facts) => ({ type: "frame", facts }));
    }
    return this;
  }

  /** Plays to the hold before the chapter that waits, and a little after it. */
  toHold(): this {
    for (let i = 0; i < 400 && this.state.kind === "playing"; i++) this.run(0.5);
    return this.run(1);
  }
}

/** No change: the true case. */
const TRUE_CASE = (): void => undefined;

/** The true case, with `change` made to its world before the start. */
const world = (change: (world: World) => void): World => {
  const made = new World();
  change(made);
  return made;
};

describe("the notice of a slow voice fires (#1394)", () => {
  test("the true case gives the voice, at the hold for the speech of the chapter", () => {
    const w = world(TRUE_CASE).start().toHold();
    expect(w.state).toMatchObject({ kind: "waiting", wait: { kind: "speak" } });
    expect(w.slows).toEqual(["phonon/zoey"]);
  });

  test("2 workers: work = 3 × seconds fires, work = 2 × seconds does not", () => {
    expect(
      world((w) => (w.pace = { workers: 2, cues: measures(3) }))
        .start()
        .toHold().slows,
    ).toEqual(["phonon/zoey"]);
    expect(
      world((w) => (w.pace = { workers: 2, cues: measures(2) }))
        .start()
        .toHold().slows,
    ).toEqual([]);
  });

  test("speed 2: work = 0.7 × seconds fires, and does not at speed 1", () => {
    const fast = world((w) => {
      w.speed = 2;
      w.pace = { workers: 1, cues: measures(0.7) };
    });
    expect(fast.start().toHold().slows).toEqual(["phonon/zoey"]);
    expect(
      world((w) => (w.pace = { workers: 1, cues: measures(0.7) }))
        .start()
        .toHold().slows,
    ).toEqual([]);
  });

  test("a shift of the timeline in the run: it still fires", () => {
    const w = world(TRUE_CASE).start().run(20);
    w.chapters = [
      { title: "", start: 0 },
      { title: "", start: 65 },
    ];
    w.duration = 95;
    w.end = 65;
    w.send(() => ({ type: "shift", by: 5 }));
    w.played += 5;
    expect(w.toHold().slows).toEqual(["phonon/zoey"]);
  });

  test("a stall with no ready sound after it gives the same result as a frame", () => {
    const w = world(TRUE_CASE).start().run(57.5);
    expect(w.state.kind).toBe("playing");
    w.now += 0.5;
    // The page's thread was busy: the sound came to the end of the ready part.
    w.played = 60;
    w.send((facts) => ({ type: "stalled", at: 60, facts }));
    expect(w.state.kind).toBe("waiting");
    expect(w.slows).toEqual(["phonon/zoey"]);
  });
});

describe("the notice of a slow voice does not fire", () => {
  test("the start: `choose` with play gives `waiting`", () => {
    const w = world((it) => (it.end = 0));
    w.start();
    expect(w.state.kind).toBe("waiting");
    w.end = 60;
    w.run(1);
    expect(w.slows).toEqual([]);
  });

  test("the first hold comes 5 s after the start of play (the title card)", () => {
    expect(
      world((w) => (w.end = 7))
        .start()
        .toHold().slows,
    ).toEqual([]);
  });

  test("`seek` and `chapter` to a place that is not ready: the wait of the seek", () => {
    for (const type of ["seek", "chapter"] as const) {
      const w = world(TRUE_CASE).start().run(40);
      w.send((facts) => ({ type, to: 70, facts }));
      expect(w.state).toMatchObject({ kind: "waiting", wait: { kind: "speak" } });
      w.run(5);
      expect(w.slows).toEqual([]);
    }
  });

  test("a seek to a ready place, then a hold 5 s later", () => {
    const w = world(TRUE_CASE).start().run(40);
    w.send((facts) => ({ type: "seek", to: 53, facts }));
    expect(w.state.kind).toBe("playing");
    expect(w.toHold().slows).toEqual([]);
  });

  test("the event `voice` during play; then a hold with 5 measures of the new voice", () => {
    const w = world(TRUE_CASE).start().run(10);
    w.end = 0;
    w.wait = { kind: "start", voice: "phonon/juniper" };
    w.send((facts) => ({ type: "voice", facts }));
    expect(w.state.kind).toBe("waiting");
    expect(w.slows).toEqual([]);
    // The build has the new voice: its measures start again.
    w.voice = "phonon/juniper";
    w.pace = { workers: 1, cues: measuresOf(2, 0.05, 7, 5) };
    w.end = 60;
    w.wait = { kind: "speak", chapter: 1, done: 2, total: 6 };
    w.send((facts) => ({ type: "built", facts }));
    expect(w.state.kind).toBe("playing");
    expect(w.toHold().slows).toEqual([]);
  });

  test("the event `speed` during play, and a hold soon after", () => {
    const w = world(TRUE_CASE).start().run(45);
    w.end = 0;
    w.wait = { kind: "draw", chapter: 0 };
    w.speed = 2;
    w.send((facts) => ({ type: "speed", facts }));
    expect(w.state.kind).toBe("waiting");
    w.end = 60;
    w.wait = { kind: "speak", chapter: 1, done: 2, total: 6 };
    w.send((facts) => ({ type: "built", facts }));
    expect(w.state.kind).toBe("playing");
    expect(w.toHold().slows).toEqual([]);
  });

  test("the wait at the hold is not `speak`: `draw`, `speech`, `build`, `voice`, `start`", () => {
    const waits: Wait[] = [
      { kind: "draw", chapter: 1 },
      { kind: "speech", done: 0, total: 1 },
      { kind: "build" },
      { kind: "voice", voice: "phonon/zoey", received: 1, total: 2 },
      { kind: "start", voice: "phonon/zoey" },
    ];
    for (const wait of waits) {
      const w = world((it) => (it.wait = wait))
        .start()
        .toHold();
      expect(w.state.kind).toBe("waiting");
      expect(w.slows).toEqual([]);
    }
  });

  test("the state after the frame is `loading` (the music)", () => {
    const w = world(TRUE_CASE).start().run(57);
    w.stems = { done: 1, total: 4 };
    w.wait = { kind: "music", done: 1, total: 4 };
    w.toHold();
    expect(w.state.kind).toBe("loading");
    expect(w.slows).toEqual([]);
  });

  test("the page is hidden at the hold", () => {
    const w = world((it) => it.visible(false));
    expect(w.start().toHold().slows).toEqual([]);
  });

  test("the page was hidden and visible again in the run", () => {
    const w = world(TRUE_CASE).start().run(30);
    w.visible(false);
    w.visible(true);
    expect(w.toHold().slows).toEqual([]);
  });

  test("a new run after the return, with measures that are not all after the floor; with 6 newer ones it fires", () => {
    const old = world(TRUE_CASE).start().run(5);
    old.visible(false);
    old.visible(true);
    old.send((facts) => ({ type: "pause", facts }));
    old.send((facts) => ({ type: "play", facts }));
    old.pace = { workers: 1, cues: measuresOf(2, 0.05, 4, 6) };
    expect(old.toHold().slows).toEqual([]);
    const newer = world(TRUE_CASE).start().run(5);
    newer.visible(false);
    newer.visible(true);
    newer.send((facts) => ({ type: "pause", facts }));
    newer.send((facts) => ({ type: "play", facts }));
    newer.pace = { workers: 1, cues: measuresOf(2, 0.05, 7, 6) };
    expect(newer.toHold().slows).toEqual(["phonon/zoey"]);
  });

  test("the clock stops (`held`), then plays again, with the old measures", () => {
    const w = world(TRUE_CASE).start().run(5);
    w.clock = false;
    w.send((facts) => ({ type: "clock", facts }));
    expect(w.state.kind).toBe("held");
    w.clock = true;
    w.send((facts) => ({ type: "clock", facts }));
    expect(w.state.kind).toBe("playing");
    expect(w.toHold().slows).toEqual([]);
  });

  test("5 measures; no pace", () => {
    expect(
      world((w) => (w.pace = { workers: 1, cues: measuresOf(2, 0.05, 1, 5) }))
        .start()
        .toHold().slows,
    ).toEqual([]);
    expect(
      world((w) => (w.pace = null))
        .start()
        .toHold().slows,
    ).toEqual([]);
  });

  test("a GC pause: 4 measures with work = 0.5 × seconds and 2 with work = 30 × seconds", () => {
    const cues = [...measuresOf(0.5, 0.05, 1, 4), ...measuresOf(30, 0.05, 5, 2)];
    expect(
      world((w) => (w.pace = { workers: 1, cues }))
        .start()
        .toHold().slows,
    ).toEqual([]);
  });

  test("a voice near real time: work = 1.2 × seconds on 1 worker", () => {
    expect(
      world((w) => (w.pace = { workers: 1, cues: measures(1.2) }))
        .start()
        .toHold().slows,
    ).toEqual([]);
  });

  test("aula-voice is slow too: reference.work = 0.3 × reference.seconds", () => {
    expect(
      world((w) => (w.pace = { workers: 1, cues: measuresOf(2, 0.3, 1, 6) }))
        .start()
        .toHold().slows,
    ).toEqual([]);
  });

  test("the chapter that blocks is 600 s long", () => {
    expect(
      world((w) => (w.duration = 660))
        .start()
        .toHold().slows,
    ).toEqual([]);
  });

  test("the voice is aula/aula", () => {
    expect(
      world((w) => (w.voice = "aula/aula"))
        .start()
        .toHold().slows,
    ).toEqual([]);
  });

  test("the ready end gets shorter during the run (an edit), then the hold", () => {
    const w = world(TRUE_CASE).start().run(20);
    w.end = 59;
    w.send((facts) => ({ type: "built", facts }));
    expect(w.state.kind).toBe("playing");
    expect(w.toHold().slows).toEqual([]);
  });

  test("a stall when the ready part goes past it: the state stays `playing`, and nothing fires", () => {
    const w = world(TRUE_CASE).start().run(57.5);
    w.now += 0.5;
    w.played = 58.5;
    w.end = 90;
    w.send((facts) => ({ type: "stalled", at: 58.5, facts }));
    expect(w.state.kind).toBe("playing");
    expect(w.slows).toEqual([]);
  });

  test("a pause and a play 1 s before the hold", () => {
    const w = world(TRUE_CASE).start().run(57);
    w.send((facts) => ({ type: "pause", facts }));
    w.send((facts) => ({ type: "play", facts }));
    expect(w.state.kind).toBe("playing");
    expect(w.toHold().slows).toEqual([]);
  });
});
