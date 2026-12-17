import { expect, test } from "vitest";

import type { State, Wait } from "../src/playback.ts";
import { WATCH, type Watch, watch } from "../src/slow-voice.ts";

const ASKED = { at: 0, chapter: 0 };

/** The player waits for `wait`. */
const waiting = (wait: Wait): State => ({ kind: "waiting", at: 60, asked: ASKED, sounded: true, since: 0, wait });

const SPEAK = waiting({ kind: "speak", chapter: 1, done: 2, total: 6 });
const PLAYING: State = { kind: "playing", at: 60, asked: ASKED };
const PAUSED: State = { kind: "paused", at: 60, asked: ASKED, sounded: true };

/** The detector with a fake clock: each step sees the state of the player at the clock's time. */
class Fake {
  watching: Watch = WATCH;
  now = 0;
  /** The ids of the videos that got the notice, in order. */
  slows: string[] = [];

  step(video: string, state: State): this {
    const seen = watch(this.watching, { type: "step", video, state, now: this.now });
    this.watching = seen.state;
    if (seen.slow != null) this.slows.push(seen.slow);
    return this;
  }

  /** The player is in `state` for `seconds`, with a frame at each second. */
  hold(video: string, state: State, seconds: number): this {
    this.step(video, state);
    for (let i = 0; i < seconds; i++) {
      this.now += 1;
      this.step(video, state);
    }
    return this;
  }

  visible(visible: boolean): this {
    const seen = watch(this.watching, { type: "visible", visible, now: this.now });
    this.watching = seen.state;
    if (seen.slow != null) this.slows.push(seen.slow);
    return this;
  }
}

test("29 s of waits for speech give no notice", () => {
  expect(new Fake().hold("a", SPEAK, 29).step("a", PLAYING).slows).toEqual([]);
});

test("30 s of waits for speech give one notice, in holds, seeks and chapters of the video", () => {
  const fake = new Fake().hold("a", SPEAK, 10).hold("a", PLAYING, 20).hold("a", SPEAK, 19).step("a", PLAYING);
  expect(fake.slows).toEqual([]);
  fake.hold("a", SPEAK, 1);
  expect(fake.slows).toEqual(["a"]);
  // One time for the video.
  fake.hold("a", SPEAK, 60);
  expect(fake.slows).toEqual(["a"]);
});

test("the waits of another video do not count, and a second video starts at 0", () => {
  const fake = new Fake().hold("a", SPEAK, 20).hold("b", SPEAK, 20).step("b", PLAYING);
  expect(fake.slows).toEqual([]);
  fake.hold("b", SPEAK, 10);
  expect(fake.slows).toEqual(["b"]);
  fake.hold("a", SPEAK, 10);
  expect(fake.slows).toEqual(["b", "a"]);
});

test("a wait for a drawing, a download, the music, a pause and a hidden page do not count", () => {
  const fake = new Fake()
    .hold("a", waiting({ kind: "draw", chapter: 1 }), 30)
    .hold("a", waiting({ kind: "music", done: 1, total: 4 }), 30)
    .hold("a", waiting({ kind: "voice", voice: "phonon/zoey", received: 1, total: 2 }), 30)
    .hold("a", PAUSED, 30)
    .hold("a", SPEAK, 29)
    .visible(false)
    .hold("a", SPEAK, 30)
    .visible(true);
  expect(fake.slows).toEqual([]);
  fake.hold("a", SPEAK, 1);
  expect(fake.slows).toEqual(["a"]);
});
