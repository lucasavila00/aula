import { describe, expect, test } from "vitest";

import type { BuiltChapter, Cue } from "aula-project";
import type { AudioLike } from "../src/capabilities.ts";
import { chapterSounds, feed } from "../src/feed.ts";
import type { ToProcessor } from "../src/worklet.ts";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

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

/** A chapter with its sound at `soundRate` (`sound`) and the cues `cues`. */
const chapter = (soundRate: number, cues: Cue[], sound: Float32Array<ArrayBuffer>): BuiltChapter => ({
  scene: { bytes: new Uint8Array(1), pictures: [] },
  width: 854,
  height: 480,
  soundRate,
  cues,
  sound,
  background: "#000000",
  stale: false,
});

const cue = (spoken: boolean): Cue => ({ spoken, sentences: 1 });

/** A sound of `length` samples: 0 before sample `from`, and 1 from it to sample `to`. */
const sound = (length: number, from: number, to: number): Float32Array<ArrayBuffer> =>
  Float32Array.from({ length }, (_, i) => (i >= from && i < to ? 1 : 0));

/** The audio messages of `sent`. */
const audios = (sent: ToProcessor[]): Extract<ToProcessor, { kind: "audio" }>[] =>
  sent.filter((m): m is Extract<ToProcessor, { kind: "audio" }> => m.kind === "audio");

describe("feed", () => {
  test("a new cue sends the samples from the first one that changed, at the sound's rate", async () => {
    await using _run = await videoRun(await pageEngine());
    const { audio, sent } = audioAt(30);
    const send = feed(audio);
    const timeline = [0];
    send.sync(chapterSounds(timeline, [chapter(30, [cue(true), cue(false)], sound(60, 0, 15))], 30), 1, 0, 1);
    const spoken = sound(60, 0, 15);
    spoken.fill(1, 30, 45);
    send.sync(chapterSounds(timeline, [chapter(30, [cue(true), cue(true)], spoken)], 30), 1, 0, 1);
    // Cue 2 starts at second 1: sample 30 of the sound, at the limit. The page
    // sends the samples from there to the end of the chapter, as a patch of the generation.
    const last = audios(sent).at(-1);
    expect(last?.generation).toBe(1);
    expect(last?.chapters.map((c) => [c.from, c.samples.length])).toEqual([[30, 30]]);
    // The same samples: nothing to send.
    const count = sent.length;
    send.sync(chapterSounds(timeline, [chapter(30, [cue(true), cue(true)], spoken.slice())], 30), 1, 0, 1);
    expect(sent.length).toBe(count);
  });

  test("a change of samples that the processor can play starts a new generation", async () => {
    await using _run = await videoRun(await pageEngine());
    const { audio, sent } = audioAt(30);
    const send = feed(audio);
    const timeline = [0];
    send.sync(chapterSounds(timeline, [chapter(30, [cue(true)], sound(60, 0, 15))], 30), 1, 0, 1);
    send.sync(chapterSounds(timeline, [chapter(30, [cue(true)], sound(60, 0, 20))], 30), 1, 0, 1);
    expect(audios(sent).map((m) => m.generation)).toEqual([1, 2]);
  });

  test("at speed 2 a chapter starts at its sample of the sound, a sample is 2 / rate seconds, and a new speed is a new generation", async () => {
    await using _run = await videoRun(await pageEngine());
    const { audio, sent } = audioAt(30);
    const send = feed(audio);
    // Chapter 2 starts at video second 2: sample 60 of the sound at 1×, and 30 at 2×.
    const at1 = [0, 60];
    const at2 = [0, 30];
    const both = (length: number) => [
      chapter(30, [cue(true)], sound(length, 0, 1)),
      chapter(30, [cue(true)], sound(length, 0, 1)),
    ];
    send.sync(chapterSounds(at1, both(60), 30), 1, 0, 3);
    send.sync(chapterSounds(at2, both(30), 30), 2, 0, 2);
    const [first, second] = audios(sent);
    expect(first).toMatchObject({ generation: 1, speed: 1 });
    expect(first?.chapters.map((c) => c.start)).toEqual([0, 60]);
    expect(second).toMatchObject({ generation: 2, speed: 2, shift: 0 });
    expect(second?.chapters.map((c) => c.start)).toEqual([0, 30]);
    // A change of the samples of chapter 2 from sample 1 of its sound (sample 31 of the timeline:
    // video second 2.07) is after the limit (2 s): a patch, with no new generation.
    send.sync(
      chapterSounds(at2, [chapter(30, [cue(true)], sound(30, 0, 1)), chapter(30, [cue(true)], sound(30, 0, 9))], 30),
      2,
      0,
      2,
    );
    expect(audios(sent).at(-1)).toMatchObject({ generation: 2, speed: 2 });
    expect(
      audios(sent)
        .at(-1)
        ?.chapters.map((c) => [c.index, c.from]),
    ).toEqual([[1, 1]]);
  });

  test("a sound at another rate than the context is an error: the page does not resample", async () => {
    await using _run = await videoRun(await pageEngine());
    const { audio } = audioAt(48_000);
    expect(() => {
      chapterSounds([0], [chapter(24_000, [cue(true)], new Float32Array(2 * 24_000))], audio.rate());
    }).toThrow("The sound of chapter 1 has 24000 samples a second, and the player plays 48000.");
  });
});
