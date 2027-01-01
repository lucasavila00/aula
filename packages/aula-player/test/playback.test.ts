import { describe, expect, test } from "vitest";

import {
  DELAY,
  type Event,
  type Facts,
  IDLE,
  next,
  positionOf,
  type State,
  shown,
  showsThumbnail,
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
  speed: 1,
  last: false,
  ready: () => 4,
  wait: () => ({ kind: "picture", chapter: 1 }),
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
  { type: "start", to: 6, facts: known },
  { type: "chapter", to: 8, facts: known },
  { type: "clock", facts: known },
  { type: "shift", by: 1 },
  { type: "changed", facts: known },
  { type: "stalled", at: 3, facts: known },
  { type: "moved", facts: known },
];

/** One state of each kind. */
const states = (): State[] => {
  const asked = { at: 0, chapter: 0 };
  return [
    IDLE,
    { kind: "paused", at: 1, asked, seen: "sound" },
    { kind: "waiting", at: 1, asked, seen: "sound", since: 0, wait: { kind: "video" } },
    { kind: "held", at: 1, asked, seen: "sound" },
    { kind: "playing", at: 1, asked },
    { kind: "ended", at: 12, asked },
  ];
};

describe("the start", () => {
  test("a click while the browser holds the clock waits for the clock, and plays when it runs", () => {
    const held = next(IDLE, { type: "choose", play: true, facts: facts({ clock: false }) });
    expect(held.kind).toBe("held");
    expect(shown(held, 5)).toMatchObject({ waiting: false, loading: false });
    // A click while it waits for the clock does not pause.
    expect(next(held, { type: "toggle", facts: facts({ clock: false }) }).kind).toBe("held");
    expect(next(held, { type: "clock", facts: facts({ now: 3 }) })).toMatchObject({ kind: "playing", at: 0 });
  });
});

describe("the loading indicator", () => {
  test("it shows only after a wait of DELAY, and goes at once when the sound starts (#771)", () => {
    // A click on a chapter that is not loaded.
    let state = next(playing(), { type: "chapter", to: 8, facts: f(1, 8) });
    expect(state).toMatchObject({ kind: "waiting", since: 1 });
    expect(shown(state, 1 + DELAY / 2).loading).toBe(false);
    expect(shown(state, 1 + DELAY).loading).toBe(true);
    // Another voice moves the timeline, and the sound is ready in the same message.
    state = run(state, { type: "shift", by: 0.5 }, { type: "changed", facts: f(2, 12) });
    expect(state).toMatchObject({ kind: "playing", at: 8.5 });
    expect(shown(state, 2)).toMatchObject({ playback: "playing", waiting: false, loading: false });
  });

  test("each wait counts from its own start; a seek during a wait goes on with the same wait", () => {
    let state = next(playing(), { type: "seek", to: 8, facts: facts({ now: 1, ready: () => 8 }) });
    expect(state).toMatchObject({ kind: "waiting", since: 1 });
    state = next(state, { type: "seek", to: 9, facts: facts({ now: 2, ready: (from) => from }) });
    expect(state).toMatchObject({ kind: "waiting", since: 1 });
    state = next(state, { type: "changed", facts: facts({ now: 3, ready: () => 12 }) });
    state = next(state, { type: "seek", to: 6, facts: facts({ now: 4, ready: () => 6.5 }) });
    expect(state).toMatchObject({ kind: "waiting", since: 4 });
  });

  test("paused, ended and held show no indicator", () => {
    for (const state of states()) {
      const show = shown(state, 100);
      const waits = state.kind === "waiting";
      expect(show.loading).toBe(waits);
      expect(show.wait).toEqual(waits ? state.wait : null);
    }
  });

  test("a wait names what it waits for now: the reason follows each new state of the video", () => {
    let state = next(IDLE, {
      type: "choose",
      play: true,
      facts: facts({ wait: () => ({ kind: "video" }), ready: () => 0 }),
    });
    expect(state).toMatchObject({ kind: "waiting", wait: { kind: "video" } });
    const sound = { kind: "sound", chapter: 0 } as const;
    state = next(state, { type: "changed", facts: facts({ now: 1, wait: () => sound, ready: () => 0 }) });
    expect(state).toMatchObject({ kind: "waiting", since: 0, wait: sound });
    expect(shown(state, 1).wait).toEqual(sound);
  });
});

/** Whether the thumbnail shows, and what is in the middle of the picture. */
const looks = (state: State) => [showsThumbnail(state), shown(state, 0).center];

test("the thumbnail stays after the click until the sound starts, with no large button over it (#3326)", () => {
  const paused = next(IDLE, { type: "choose", play: false, facts: facts({}) });
  expect(looks(paused)).toEqual([true, "start"]);
  const waiting = next(paused, { type: "toggle", facts: facts({ ready: () => 0 }) });
  expect(looks(waiting)).toEqual([true, null]);
  expect(looks(next(waiting, { type: "changed", facts: facts({}) }))).toEqual([false, "controls"]);
});

describe("events in an unusual order", () => {
  test("a state of the video after a seek: the wait goes on for the new place", () => {
    const seek = next(playing(), { type: "seek", to: 9, facts: facts({ now: 1, ready: (from) => from }) });
    // The state has the chapter of the old place: nothing is ready at the new one.
    const after = next(seek, { type: "changed", facts: facts({ now: 1.2, ready: (from) => from }) });
    expect(after).toMatchObject({ kind: "waiting", at: 9, since: 1 });
    expect(after.kind !== "idle" && after.asked).toBe(seek.kind !== "idle" && seek.asked);
  });

  test("a sound that comes after a pause does not start playback", () => {
    const waiting = next(playing(), { type: "seek", to: 9, facts: facts({ ready: (from) => from }) });
    const paused = next(waiting, { type: "pause", facts: facts({}) });
    expect(paused).toMatchObject({ kind: "paused", at: 9 });
    expect(next(paused, { type: "changed", facts: facts({ ready: () => 12 }) })).toBe(paused);
    expect(next(paused, { type: "moved", facts: facts({ ready: () => 12 }) }).kind).toBe("paused");
  });

  test("playback holds with fewer than 2 seconds of sound ready at each speed: at 3× they are 6 video seconds", () => {
    const at = (ready: number): State => next(playing(), { type: "moved", facts: { ...f(1, ready), speed: 3 } });
    expect(at(6.9).kind).toBe("waiting");
    expect(at(7).kind).toBe("playing");
  });

  test("the end of the ready part during playback is a wait; the end of the video is the end", () => {
    // The sound stalls at the end of chapter 0, and chapter 1 is not ready.
    const waiting = next(playing(), { type: "stalled", at: 4, facts: facts({ now: 4.5 }) });
    expect(waiting).toMatchObject({ kind: "waiting", at: 4, seen: "sound" });
    expect(shown(waiting, 4.5).playback).toBe("playing");
    // The ready part grew while the stall was on its way: the processor has the new limit, and
    // it plays on. Also with less than the buffer of a start ready.
    const before = playing();
    expect(next(before, { type: "stalled", at: 4, facts: facts({ now: 4.5, ready: () => 12 }) })).toBe(before);
    expect(next(before, { type: "stalled", at: 4, facts: facts({ now: 4.5, ready: () => 4.3 }) })).toBe(before);
    // All loaded: the sound stalls at the end of the video.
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
});

describe("the hold (#1022)", () => {
  test("a sound that comes to the end of the video ends it", () => {
    const end = next(playing(), { type: "seek", to: 10.5, facts: f(1, 12) });
    const after = next(end, { type: "moved", facts: facts({ now: 3, played: 12, last: true, ready: () => 12 }) });
    expect(after).toMatchObject({ kind: "ended", at: 12 });
  });
});

describe("the sound and the video", () => {
  test("a new state of the video does not change playback: the output plays the new sound", () => {
    const same = playing();
    expect(next(same, { type: "changed", facts: facts({ now: 0.9 }) })).toBe(same);
  });
});

test("a start after a wait keeps the place of the paint worker: the position of the sound before it is old", () => {
  const waiting = next(IDLE, { type: "choose", play: true, facts: facts({ ready: () => 0 }) });
  const start = next(waiting, { type: "changed", facts: facts({ now: 20, played: 11 }) });
  expect(start).toMatchObject({ kind: "playing", at: 0, asked: { at: 0, chapter: 0 } });
});

describe("every state with every event", () => {
  test("the indicator shows only while it waits, a pause never wants playback, and idle stays idle", () => {
    /** Each rule that a transition breaks. */
    const broken: string[] = [];
    const all = [facts({}), facts({ clock: false }), facts({ ready: (from) => from })];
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
            ["the indicator only in a wait", show.loading === (after.kind === "waiting")],
            ["the clock runs only while it plays", show.running === (after.kind === "playing")],
            ["a position", Number.isFinite(positionOf(after, known.played + 1))],
          ];
          for (const [rule, kept] of rules) if (!kept) broken.push(`${name}: ${rule}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });
});
