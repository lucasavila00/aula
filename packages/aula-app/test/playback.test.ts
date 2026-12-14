import { describe, expect, test } from "vitest";

import {
  BUFFER,
  DELAY,
  type Event,
  type Facts,
  IDLE,
  next,
  position,
  type State,
  shown,
  wants,
} from "../src/playback.ts";

/** Three chapters of 4 s. `ready` is the end of the ready part from any second: by default, all of
 * chapter 0 is ready. `played`, the position of the sound, is at `now` by default: a video that
 * plays from second 0 at audio time 0. */
const facts = (over: Partial<Facts>): Facts => ({
  now: 0,
  played: over.now ?? 0,
  clock: true,
  chapters: [
    { title: "A", start: 0 },
    { title: "B", start: 4 },
    { title: "C", start: 8 },
  ],
  duration: 12,
  last: false,
  failed: false,
  stems: null,
  ready: () => 4,
  wait: () => ({ kind: "draw", chapter: 1 }),
  ...over,
});

/** The facts at audio time `now`, with the ready part to video second `ready`. */
const f = (now: number, ready: number): Facts => facts({ now, ready: () => ready });

/** The state after each event, from `state`. */
const run = (state: State, ...events: Event[]): State => events.reduce(next, state);

/** A video that plays from second 0, started at audio time 0. */
const playing = (): State => next(IDLE, { type: "choose", play: true, facts: facts({}) });

/** Every kind of event, with `known`. */
const events = (known: Facts): Event[] => [
  { type: "choose", play: true, facts: known },
  { type: "choose", play: false, facts: known },
  { type: "play", facts: known },
  { type: "pause", facts: known },
  { type: "toggle", facts: known },
  { type: "seek", to: 6, facts: known },
  { type: "chapter", to: 8, facts: known },
  { type: "clock", facts: known },
  { type: "shift", by: 1 },
  { type: "built", facts: known },
  { type: "stalled", at: 3, facts: known },
  { type: "frame", facts: known },
];

/** One state of each kind. */
const states = (): State[] => {
  const asked = { at: 0, chapter: 0 };
  return [
    IDLE,
    { kind: "paused", at: 1, asked, sounded: true },
    { kind: "loading", at: 1, asked, sounded: false, since: 0, wait: { kind: "music", done: 0, total: 2 } },
    { kind: "waiting", at: 1, asked, sounded: true, since: 0, wait: { kind: "build" } },
    { kind: "held", at: 1, asked, sounded: true },
    { kind: "failed", at: 1, asked, sounded: true },
    { kind: "playing", at: 1, asked },
    { kind: "ended", at: 12, asked },
  ];
};

describe("the start", () => {
  test("a chosen video plays at once when 2 s are ready, and stays paused at 0:00 without play", () => {
    expect(playing()).toMatchObject({ kind: "playing", at: 0 });
    expect(next(IDLE, { type: "choose", play: false, facts: facts({}) })).toMatchObject({ kind: "paused", at: 0 });
  });

  test("it waits until 2 s are ready after the position, or the rest of the video", () => {
    const waiting = next(IDLE, { type: "choose", play: true, facts: facts({ ready: () => BUFFER - 0.5 }) });
    expect(waiting).toMatchObject({ kind: "waiting", sounded: false });
    expect(shown(waiting, 0).playback).toBe("starting");
    // The last 2 s of the video are ready: it starts.
    const end = next(waiting, { type: "seek", to: 11.5, facts: facts({ ready: () => 12 }) });
    expect(end).toMatchObject({ kind: "playing", at: 11.5 });
  });

  test("while the files of the video load, it holds playback in `loading`, with the indicator after the delay", () => {
    const stems = { done: 1, total: 3 };
    const music = facts({ stems, now: 1, wait: () => ({ kind: "music", ...stems }) });
    const loading = next(IDLE, { type: "choose", play: true, facts: music });
    expect(loading).toMatchObject({ kind: "loading", since: 1 });
    expect(shown(loading, 1)).toMatchObject({ playback: "starting", waiting: true, loading: false });
    expect(shown(loading, 1 + DELAY)).toMatchObject({ loading: true, wait: { kind: "music", done: 1, total: 3 } });
    // The files load, and the build is not ready yet: the same wait goes on.
    const waiting = next(loading, { type: "frame", facts: facts({ now: 2, ready: () => 0 }) });
    expect(waiting).toMatchObject({ kind: "waiting", since: 1 });
    expect(next(waiting, { type: "frame", facts: facts({ now: 2 }) }).kind).toBe("playing");
  });

  test("a click while the browser holds the clock waits for the clock, and plays when it runs", () => {
    const held = next(IDLE, { type: "choose", play: true, facts: facts({ clock: false }) });
    expect(held.kind).toBe("held");
    expect(shown(held, 5)).toMatchObject({ waiting: false, loading: false });
    // A click while it waits for the clock does not pause.
    expect(next(held, { type: "toggle", facts: facts({ clock: false }) }).kind).toBe("held");
    expect(next(held, { type: "clock", facts: facts({ now: 3 }) })).toMatchObject({ kind: "playing", at: 0 });
    // With no change event (it comes late, or not at all), the next frame sees the clock run.
    expect(next(held, { type: "frame", facts: facts({ now: 3 }) })).toMatchObject({ kind: "playing", at: 0 });
  });
});

describe("the loading indicator", () => {
  test("it shows only after a wait of DELAY, and goes at once when the sound starts (#771)", () => {
    // A click on a chapter that is not drawn.
    let state = next(playing(), { type: "chapter", to: 8, facts: f(1, 8) });
    expect(state).toMatchObject({ kind: "waiting", since: 1 });
    expect(shown(state, 1 + DELAY / 2).loading).toBe(false);
    expect(shown(state, 1 + DELAY).loading).toBe(true);
    // The drawing comes and changes the timeline, and the sound is ready in the same message.
    state = run(state, { type: "shift", by: 0.5 }, { type: "built", facts: f(2, 12) });
    expect(state).toMatchObject({ kind: "playing", at: 8.5 });
    expect(shown(state, 2)).toMatchObject({ playback: "playing", waiting: false, loading: false });
  });

  test("each wait counts from its own start; a seek during a wait goes on with the same wait", () => {
    let state = next(playing(), { type: "seek", to: 8, facts: facts({ now: 1, ready: () => 8 }) });
    expect(state).toMatchObject({ kind: "waiting", since: 1 });
    state = next(state, { type: "seek", to: 9, facts: facts({ now: 2, ready: (from) => from }) });
    expect(state).toMatchObject({ kind: "waiting", since: 1 });
    state = next(state, { type: "built", facts: facts({ now: 3, ready: () => 12 }) });
    state = next(state, { type: "seek", to: 6, facts: facts({ now: 4, ready: () => 6.5 }) });
    expect(state).toMatchObject({ kind: "waiting", since: 4 });
  });

  test("paused, ended, held and failed show no indicator; a failed build shows its error", () => {
    for (const state of states()) {
      const show = shown(state, 100);
      const waits = state.kind === "waiting" || state.kind === "loading";
      expect(show.loading).toBe(waits);
      expect(show.wait).toEqual(waits ? state.wait : null);
      expect(show.failed).toBe(state.kind === "failed");
    }
  });

  test("a wait names what it waits for now: the reason follows the facts at each frame", () => {
    let state = next(IDLE, {
      type: "choose",
      play: true,
      facts: facts({ wait: () => ({ kind: "build" }), ready: () => 0 }),
    });
    expect(state).toMatchObject({ kind: "waiting", wait: { kind: "build" } });
    const speech = { kind: "speech", done: 1, total: 2 } as const;
    state = next(state, { type: "frame", facts: facts({ now: 1, wait: () => speech, ready: () => 0 }) });
    expect(state).toMatchObject({ kind: "waiting", since: 0, wait: speech });
    expect(shown(state, 1).wait).toEqual(speech);
  });
});

describe("events in an unusual order", () => {
  test("a message of the build after a seek: the wait goes on for the new place", () => {
    const seek = next(playing(), { type: "seek", to: 9, facts: facts({ now: 1, ready: (from) => from }) });
    // The build gives the chapter of the old place: nothing is ready at the new one.
    const after = next(seek, { type: "built", facts: facts({ now: 1.2, ready: (from) => from }) });
    expect(after).toMatchObject({ kind: "waiting", at: 9, since: 1 });
    expect(after.kind !== "idle" && after.asked).toBe(seek.kind !== "idle" && seek.asked);
  });

  test("a sound that comes after a pause does not start playback", () => {
    const waiting = next(playing(), { type: "seek", to: 9, facts: facts({ ready: (from) => from }) });
    const paused = next(waiting, { type: "pause", facts: facts({}) });
    expect(paused).toMatchObject({ kind: "paused", at: 9 });
    expect(next(paused, { type: "built", facts: facts({ ready: () => 12 }) })).toBe(paused);
    expect(next(paused, { type: "frame", facts: facts({ ready: () => 12 }) }).kind).toBe("paused");
  });

  test("the end of the ready part during playback is a wait; the end of the video is the end", () => {
    // The sound stalls at the end of chapter 0, and chapter 1 is not ready.
    const waiting = next(playing(), { type: "stalled", at: 4, facts: facts({ now: 4.5 }) });
    expect(waiting).toMatchObject({ kind: "waiting", at: 4, sounded: true });
    expect(shown(waiting, 4.5).playback).toBe("playing");
    // The ready part grew while the stall was on its way: the processor has the new limit, and
    // it plays on. Also with less than the buffer of a start ready.
    const before = playing();
    expect(next(before, { type: "stalled", at: 4, facts: facts({ now: 4.5, ready: () => 12 }) })).toBe(before);
    expect(next(before, { type: "stalled", at: 4, facts: facts({ now: 4.5, ready: () => 4.3 }) })).toBe(before);
    // All drawn: the sound stalls at the end of the video.
    const end = next(playing(), { type: "stalled", at: 12, facts: facts({ now: 13, last: true, ready: () => 12 }) });
    expect(end).toMatchObject({ kind: "ended", at: 12 });
    expect(shown(end, 13)).toMatchObject({ playback: "ended", loading: false });
    // A stall that comes after a pause changes nothing.
    const paused = next(playing(), { type: "pause", facts: facts({ now: 2 }) });
    expect(next(paused, { type: "stalled", at: 4, facts: facts({ now: 4.5 }) })).toBe(paused);
  });

  test("an end of the clock during a wait holds it; the clock comes back and the wait goes on", () => {
    const waiting = next(playing(), { type: "seek", to: 9, facts: facts({ now: 1, ready: (from) => from }) });
    const held = next(waiting, { type: "clock", facts: facts({ clock: false }) });
    expect(held).toMatchObject({ kind: "held", at: 9 });
    expect(next(held, { type: "clock", facts: facts({ now: 2, ready: (from) => from }) })).toMatchObject({
      kind: "waiting",
      since: 2,
    });
  });

  test("the clock stops while it plays: it holds at the position", () => {
    const held = next(playing(), { type: "clock", facts: facts({ now: 2.1, played: 2, clock: false }) });
    expect(held).toMatchObject({ kind: "held", at: 2 });
  });

  test("a build that fails during a wait: no indicator; it waits again when the errors go", () => {
    const waiting = next(playing(), { type: "seek", to: 9, facts: facts({ ready: (from) => from }) });
    const failed = next(waiting, {
      type: "built",
      facts: facts({ failed: true, ready: (from) => from }),
    });
    expect(failed.kind).toBe("failed");
    expect(shown(failed, 10).loading).toBe(false);
    // A failed build does not stop what is ready.
    expect(next(failed, { type: "built", facts: facts({ failed: true, ready: () => 12 }) }).kind).toBe("playing");
    expect(next(failed, { type: "built", facts: facts({ now: 3, ready: (from) => from }) })).toMatchObject({
      kind: "waiting",
      since: 3,
    });
  });

  test("a click on a chapter while the video is paused or ended plays from its start", () => {
    const paused = next(playing(), { type: "pause", facts: facts({ now: 1.1 }) });
    expect(next(paused, { type: "chapter", to: 4, facts: facts({ ready: () => 8 }) })).toMatchObject({
      kind: "playing",
      at: 4,
      asked: { at: 4, chapter: 1 },
    });
    const ended: State = { kind: "ended", at: 12, asked: { at: 8, chapter: 2 } };
    expect(next(ended, { type: "chapter", to: 4, facts: facts({ ready: () => 8 }) })).toMatchObject({
      kind: "playing",
      at: 4,
    });
  });

  test("play after the end starts again at 0:00 and tells the build", () => {
    const ended: State = { kind: "ended", at: 12, asked: { at: 8, chapter: 2 } };
    expect(next(ended, { type: "play", facts: facts({}) })).toMatchObject({
      kind: "playing",
      at: 0,
      asked: { at: 0, chapter: 0 },
    });
    // A pause keeps the end.
    expect(next(ended, { type: "pause", facts: facts({}) })).toBe(ended);
  });
});

describe("the hold (#1022)", () => {
  test("it holds at the position when fewer than 2 s after it are ready, with the indicator after the delay", () => {
    // Chapter 0 (to 4 s) is ready. At 1.9 s, 2.1 s are ready: it plays on (the build gets the
    // new place: the position moved 1 s or more).
    const start = playing();
    expect(next(start, { type: "frame", facts: f(1.9, 4) })).toMatchObject({ kind: "playing" });
    // At 2.1 s, 1.9 s are ready: it holds there, before the sound comes to the end of the ready part.
    const held = next(start, { type: "frame", facts: f(2.1, 4) });
    expect(held).toMatchObject({
      kind: "waiting",
      at: 2.1,
      sounded: true,
      since: 2.1,
      wait: { kind: "draw", chapter: 1 },
    });
    expect(BUFFER).toBe(2);
    expect(shown(held, 2.1 + DELAY / 2)).toMatchObject({ playback: "playing", loading: false });
    expect(shown(held, 2.1 + DELAY)).toMatchObject({ playback: "playing", waiting: true, loading: true });
    // A frame with the same facts: it still waits, with the same start.
    expect(next(held, { type: "frame", facts: f(2.5, 4) })).toMatchObject({ kind: "waiting", at: 2.1, since: 2.1 });
  });

  test("it plays again from the position when 2 s are ready, or the rest of the video", () => {
    const held = next(playing(), { type: "frame", facts: f(2.1, 4) });
    // The next cue makes 1.95 s ready after the position: it still waits.
    expect(next(held, { type: "built", facts: f(3, 4.05) }).kind).toBe("waiting");
    expect(next(held, { type: "built", facts: f(3, 4.1) })).toMatchObject({ kind: "playing", at: 2.1 });
    // The end of the video: less than 2 s are left, and all of it is ready.
    const end = next(playing(), { type: "seek", to: 10.5, facts: f(1, 12) });
    expect(end).toMatchObject({ kind: "playing", at: 10.5 });
    expect(next(end, { type: "frame", facts: facts({ now: 2, played: 11.5, ready: () => 12 }) }).kind).toBe("playing");
  });

  test("a sound that comes to the end of the video ends it", () => {
    const end = next(playing(), { type: "seek", to: 10.5, facts: f(1, 12) });
    const after = next(end, { type: "frame", facts: facts({ now: 3, played: 12, last: true, ready: () => 12 }) });
    expect(after).toMatchObject({ kind: "ended", at: 12 });
  });
});

describe("the sound and the build", () => {
  test("a new state of the build does not change playback: the worklet plays the new sound", () => {
    const same = playing();
    expect(next(same, { type: "built", facts: facts({ now: 1.1 }) })).toBe(same);
  });

  test("a moved timeline keeps the position in its chapter; the position is the position of the sound", () => {
    const state = next(playing(), { type: "shift", by: -1 });
    expect(state).toMatchObject({ kind: "playing", at: -1 });
    expect(position(state, 1.1)).toBe(1.1);
    const paused = next(state, { type: "pause", facts: facts({ now: 2, played: 1.5 }) });
    expect(position(paused, 7)).toBe(1.5);
  });

  test("the build hears of the place when playback enters the next chapter, once", () => {
    const start = playing();
    const inside = next(start, { type: "frame", facts: facts({ now: 0.5, ready: () => 12 }) });
    expect(inside).toBe(start);
    const crossed = next(inside, { type: "frame", facts: facts({ now: 4.15, ready: () => 12 }) });
    expect(crossed.kind !== "idle" && crossed.asked).toEqual({ at: 4.15, chapter: 1 });
    expect(next(crossed, { type: "frame", facts: facts({ now: 5, ready: () => 12 }) })).toBe(crossed);
  });

  test("the build hears of the place one time for each second of play, and never while paused", () => {
    let state = playing();
    const places: number[] = [];
    // A frame each 0.1 s for 3.5 s of play, in chapter 0 (it ends at 4 s).
    for (let i = 1; i <= 35; i++) {
      const after = next(state, { type: "frame", facts: facts({ now: i / 10, ready: () => 12 }) });
      if (after.kind !== "idle" && state.kind !== "idle" && after.asked !== state.asked) places.push(after.asked.at);
      state = after;
    }
    expect(places.map((at) => Math.round(at * 10) / 10)).toEqual([1, 2, 3]);
    const paused = next(state, { type: "pause", facts: facts({ now: 3.5, ready: () => 12 }) });
    let still = paused;
    for (let i = 36; i <= 60; i++)
      still = next(still, { type: "frame", facts: facts({ now: i / 10, ready: () => 12 }) });
    expect(still.kind !== "idle" && still.asked).toBe(paused.kind !== "idle" && paused.asked);
  });
});

describe("every state with every event", () => {
  test("the indicator shows only while it waits, a pause never wants playback, and idle stays idle", () => {
    /** Each rule that a transition breaks. */
    const broken: string[] = [];
    const all = [facts({}), facts({ clock: false }), facts({ ready: (from) => from }), facts({ failed: true })];
    for (const [k, known] of all.entries()) {
      for (const state of states()) {
        for (const event of events(known)) {
          const after = next(state, event);
          const name = `${String(k)}: ${state.kind} + ${event.type} → ${after.kind}`;
          const show = shown(after, known.now + 10);
          const rules: [string, boolean][] = [
            ["idle stays idle", state.kind !== "idle" || event.type === "choose" || after === state],
            ["a pause does not want playback", event.type !== "pause" || !wants(after)],
            ["no clock: held", known.clock || event.type === "shift" || !wants(after) || after.kind === "held"],
            ["the indicator only in a wait", show.loading === (after.kind === "waiting" || after.kind === "loading")],
            ["the clock runs only while it plays", show.running === (after.kind === "playing")],
            ["a position", Number.isFinite(position(after, known.played + 1))],
          ];
          for (const [rule, kept] of rules) if (!kept) broken.push(`${name}: ${rule}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });
});
