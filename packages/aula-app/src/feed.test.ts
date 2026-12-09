import { describe, expect, test } from "vitest";

import type { BuiltChapter, Cue } from "@beff/aula-video";
import type { AudioLike } from "./capabilities.ts";
import { feed } from "./feed.ts";
import type { ToProcessor } from "./worklet.ts";

/** The audio of a page whose context plays at `rate`: it keeps what the page sends. */
function audioAt(rate: number): { audio: AudioLike; sent: ToProcessor[] } {
  const sent: ToProcessor[] = [];
  const audio: AudioLike = {
    resume: () => Promise.resolve(),
    changed: () => undefined,
    check: () => undefined,
    now: () => 0,
    heard: () => 0,
    running: () => true,
    send: (message) => {
      sent.push(message);
    },
    listen: () => undefined,
    volume: () => undefined,
    rate: () => rate,
    made: (listener) => {
      listener(rate);
    },
  };
  return { audio, sent };
}

/** A chapter of 2 seconds at 10 samples a second (the narration), with its sound at `soundRate`
 * and the cues `cues`. */
const chapter = (soundRate: number, cues: Cue[]): BuiltChapter => ({
  scene: new Uint8Array(1),
  rate: 10,
  soundRate,
  length: 20,
  cues,
  sound: new Float32Array(2 * soundRate),
  embeds: [],
  captions: [],
  stale: false,
});

const cue = (at: number, spoken: boolean): Cue => ({ at, length: 5, spoken, sentences: 1 });

describe("feed", () => {
  test("a sound at the rate of the context: a new cue sends the samples from its place, at the sound's rate", () => {
    const { audio, sent } = audioAt(30);
    const send = feed(audio);
    const timeline = [{ title: "one", start: 0 }];
    send.sync(timeline, [chapter(30, [cue(0, true), cue(10, false)])], 0, 1);
    send.sync(timeline, [chapter(30, [cue(0, true), cue(10, true)])], 0, 1);
    const last = sent.at(-1);
    // Cue 2 starts at sample 10 of the narration: sample 30 of the sound, to its end.
    expect(last?.kind === "audio" ? last.chapters.map((c) => [c.from, c.samples.length]) : null).toEqual([[30, 30]]);
  });

  test("a sound at another rate than the context is an error: the page does not resample", () => {
    const { audio } = audioAt(48_000);
    expect(() => {
      feed(audio).sync([{ title: "one", start: 0 }], [chapter(24_000, [cue(0, true)])], 0, 1);
    }).toThrow("The sound of chapter 1 has 24000 samples a second, and the player plays 48000.");
  });
});
