import { describe, expect, test } from "vitest";

import { CROSS, FADE, type FromProcessor, type Patch, playerProcessor, type ToProcessor } from "./worklet.ts";

// The processor of the player's sound, in Node: the test calls `process()` with fake globals of
// the audio worklet scope (`sampleRate`, `currentFrame`) and a fake port. No AudioContext, so no
// sound goes to the speakers.

/** The output rate and the rate of the mix in most cases: 1000 samples a second, so a fade is 10
 * samples and a cross-fade 50. */
const RATE = 1000;
const F = Math.round(FADE * RATE);
const C = Math.round(CROSS * RATE);
/** The frames of one block of the audio thread. */
const BLOCK = 128;

/** A processor on fake globals: `send` gives it a message, `run` renders `count` samples. */
function processor(rate = RATE) {
  const scope = { sampleRate: rate, currentFrame: 0 };
  const received: FromProcessor[] = [];
  const listeners: ((event: MessageEvent<ToProcessor>) => void)[] = [];
  class FakeProcessor {
    readonly port = {
      addEventListener: (_type: "message", listener: (event: MessageEvent<ToProcessor>) => void) => {
        listeners.push(listener);
      },
      start: () => undefined,
      postMessage: (message: FromProcessor) => {
        received.push(message);
      },
    };
  }
  const Player = playerProcessor(scope, FakeProcessor);
  const node = new Player();
  /** Every sample that it made, from frame 0. */
  const out: number[] = [];
  return {
    received,
    out,
    send: (message: ToProcessor) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the processor reads only `data`
      const event = { data: message } as MessageEvent<ToProcessor>;
      for (const listener of listeners) listener(event);
    },
    /** Renders `count` samples, in blocks. */
    run: (count: number) => {
      for (let left = count; left > 0; left -= BLOCK) {
        const block = new Float32Array(Math.min(BLOCK, left));
        node.process([], [[block]]);
        out.push(...block);
        scope.currentFrame += block.length;
      }
    },
    frame: () => scope.currentFrame,
  };
}

/** The audio of a chapter: `length` samples and a tail of `tail` samples, with `value(i)`. */
const chapterOf = (length: number, tail: number, value: (i: number) => number): Float32Array<ArrayBuffer> =>
  Float32Array.from({ length: length + tail }, (_, i) => value(i));

/** The audio of a video from its chapters, as `join` of crates/aula-engine/src/mix.rs makes it:
 * each chapter at the sum of the lengths before it, its tail added to the chapters after it. */
function join(parts: { samples: Float32Array; length: number }[]): Float32Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Float32Array(total);
  let start = 0;
  for (const part of parts) {
    const end = Math.min(start + part.samples.length, total);
    for (let i = start; i < end; i++) out[i] = (out[i] ?? 0) + (part.samples[i - start] ?? 0);
    start += part.length;
  }
  return out;
}

/** Audio of generation `generation`: the chapters, from their first sample, and the limit. */
const audio = (generation: number, chapters: Patch[], limit: number, shift = 0, drop: number[] = []): ToProcessor => ({
  kind: "audio",
  generation,
  rate: RATE,
  shift,
  chapters,
  drop,
  limit,
});

/** One chapter of `samples` samples of value 1 (the level of the output is the gain). */
const level = (samples: number): Patch => ({ index: 0, start: 0, from: 0, samples: new Float32Array(samples).fill(1) });

/** A slow sine wave: sample `i` is `peak` times the sine of `i / period`. */
const toneOf =
  (period: number, peak: number) =>
  (i: number): number =>
    peak * Math.sin(i / period);

/** A ramp: the value of each sample says its index. */
const ramp = (i: number): number => i / 4096;

/** The values as the output stores them (32-bit floats). */
const f32 = (values: number[]): number[] => values.map((value) => Math.fround(value));

/** The largest step between two samples of `values`. */
const largest = (values: readonly number[]): number =>
  values.reduce((most, value, i) => (i === 0 ? 0 : Math.max(most, Math.abs(value - (values[i - 1] ?? 0)))), 0);

/** The segments of the clock in `received`. */
const segments = (received: FromProcessor[]) =>
  received.filter((m): m is Extract<FromProcessor, { kind: "segment" }> => m.kind === "segment");

describe("the processor of the player's sound", () => {
  test("chapters with tails: the output is `join` of the same parts, sample for sample", () => {
    const lengths = [300, 200, 250];
    const tails = [100, 100, 0];
    const parts = lengths.map((length, c) => ({
      samples: chapterOf(length, tails[c] ?? 0, (i) => 0.3 * Math.sin((i + 7 * c) / 9) + 0.1 * c),
      length,
    }));
    const expected = join(parts);
    const { send, run, out } = processor();
    let start = 0;
    const chapters = parts.map((part, index) => {
      const patch = { index, start, from: 0, samples: part.samples.slice() };
      start += part.length;
      return patch;
    });
    send(audio(1, chapters, start / RATE));
    send({ kind: "play", id: 1, at: 0, limit: start / RATE });
    run(start + 200);
    // The gain rises in the first `F` samples and falls in the last `F` before the end: each
    // output sample is the sample of `join` at that gain.
    for (let i = 0; i < start; i++) {
      const gain = Math.min(i + 1, F, start - i);
      expect(out[i]).toBe(Math.fround(((expected[i] ?? 0) * gain) / F));
    }
    expect(out.slice(start)).toEqual(Array.from({ length: 200 }, () => 0));
  });

  test("pause, play, seek and a chapter jump, also during a fall or a rise: no step larger than the samples and the slope", () => {
    const length = 5000;
    const tone = toneOf(20, 0.5);
    const samples = chapterOf(length, 0, tone);
    const { send, run, out } = processor();
    send(audio(1, [{ index: 0, start: 0, from: 0, samples }], length / RATE));
    send({ kind: "play", id: 1, at: 0, limit: length / RATE });
    run(300);
    // A pause, and a play during its fall.
    send({ kind: "pause", id: 2 });
    run(4);
    send({ kind: "play", id: 3, at: 0.5, limit: length / RATE });
    run(300);
    // A seek during the rise.
    send({ kind: "play", id: 4, at: 2, limit: length / RATE });
    run(5);
    send({ kind: "play", id: 5, at: 3, limit: length / RATE });
    run(300);
    // A chapter jump (a play at the start of a chapter) during a fall of a pause.
    send({ kind: "pause", id: 6 });
    run(7);
    send({ kind: "play", id: 7, at: 1, limit: length / RATE });
    run(300);
    const step = Math.max(...Array.from({ length }, (_, i) => Math.abs(tone(i + 1) - tone(i))));
    expect(largest(out)).toBeLessThanOrEqual(step + 0.5 / F + 1e-6);
  });

  test("each fall and each rise is exactly `FADE` long", () => {
    const { send, run, out } = processor();
    send(audio(1, [level(10_000)], 10));
    send({ kind: "play", id: 1, at: 0, limit: 10 });
    run(100);
    expect(out.slice(0, F + 1)).toEqual(f32(Array.from({ length: F + 1 }, (_, i) => Math.min(i + 1, F) / F)));
    send({ kind: "pause", id: 2 });
    run(100);
    // The fall starts at the next sample, and it is at 0 after `F` samples.
    expect(out.slice(100, 100 + F + 1)).toEqual(
      f32(Array.from({ length: F + 1 }, (_, i) => (F - 1 - Math.min(i, F - 1)) / F)),
    );
    expect(out.slice(100 + F)).toEqual(Array.from({ length: 100 - F }, () => 0));
    // A seek while it plays: a fall of `F` samples to 0, then a rise of `F` samples from 0.
    send({ kind: "play", id: 3, at: 1, limit: 10 });
    run(100);
    send({ kind: "play", id: 4, at: 5, limit: 10 });
    run(100);
    const seek = out.slice(300, 300 + 2 * F);
    expect(seek.slice(0, F)).toEqual(f32(Array.from({ length: F }, (_, i) => (F - 1 - i) / F)));
    expect(seek.slice(F - 1, 2 * F)).toEqual(f32(Array.from({ length: F + 1 }, (_, i) => i / F)));
  });

  test("the limit: the sound is 0 exactly at the limit, it says that it stalled, and it rises again when the limit moves", () => {
    const { send, run, out, received } = processor();
    const limit = 500;
    send(audio(1, [level(2000)], limit / RATE));
    send({ kind: "play", id: 1, at: 0, limit: limit / RATE });
    run(700);
    // The gain falls to reach 0 at the limit: the sample `k` before the limit has gain k / F.
    for (let k = 1; k <= F; k++) expect(out[limit - k]).toBe(Math.fround(k / F));
    expect(out.slice(limit)).toEqual(Array.from({ length: 200 }, () => 0));
    expect(received.filter((m) => m.kind === "stalled")).toEqual([
      { kind: "stalled", id: 1, generation: 1, at: limit / RATE },
    ]);
    expect(segments(received).at(-1)).toMatchObject({ time: limit / RATE, at: limit / RATE, moving: false });
    // The narrator speaks the next cue: the limit moves, and the sound rises from the limit.
    send(audio(1, [], 1));
    run(100);
    expect(out.slice(700, 700 + F)).toEqual(f32(Array.from({ length: F }, (_, i) => (i + 1) / F)));
    expect(segments(received).at(-1)).toMatchObject({ time: 0.7, at: limit / RATE, moving: true });
  });

  test("new samples after the limit do not change the output before the limit", () => {
    const tone = toneOf(13, 0.4);
    const run = (patch: boolean): number[] => {
      const it = processor();
      const samples = chapterOf(1000, 0, (i) => (i < 600 ? tone(i) : 0));
      it.send(audio(1, [{ index: 0, start: 0, from: 0, samples }], 0.6));
      it.send({ kind: "play", id: 1, at: 0, limit: 0.6 });
      it.run(300);
      // A cue spoken after the limit: its samples from its start, and a new limit.
      if (patch)
        it.send(audio(1, [{ index: 0, start: 0, from: 600, samples: chapterOf(400, 0, (i) => tone(i)) }], 0.6));
      it.run(300);
      return it.out;
    };
    expect(run(true).slice(0, 600)).toEqual(run(false).slice(0, 600));
  });

  test("a new generation: a cross-fade of `CROSS` at the position", () => {
    const { send, run, out, received } = processor();
    send(audio(1, [level(5000)], 5));
    send({ kind: "play", id: 1, at: 0, limit: 5 });
    run(200);
    // An edit: the chapter's samples are 0.5 now, from the same position.
    send(audio(2, [{ index: 0, start: 0, from: 0, samples: new Float32Array(5000).fill(0.5) }], 5));
    run(200);
    const cross = out.slice(200, 200 + C + 1);
    expect(cross).toEqual(
      Array.from({ length: C + 1 }, (_, i) => Math.fround(i < C ? 0.5 * (i / C) + (C - i) / C : 0.5)),
    );
    expect(out.slice(200 + C)).toEqual(Array.from({ length: 200 - C }, () => 0.5));
    // The clock goes on with no new segment: the page moves the segments of a generation by its
    // shift (feed.ts).
    expect(segments(received)).toEqual([{ kind: "segment", id: 1, generation: 1, time: 0, at: 0, moving: true }]);
  });

  test("a new generation that moves the timeline: the position moves with it", () => {
    const { send, run, out, received } = processor();
    send(audio(1, [{ index: 0, start: 0, from: 0, samples: chapterOf(3000, 0, ramp) }], 3));
    send({ kind: "play", id: 1, at: 0, limit: 3 });
    run(300);
    // A chapter of 1 s before the position is drawn: the same chapter is at 1 s now.
    send(audio(2, [{ index: 1, start: 1000, from: 0, samples: chapterOf(3000, 0, ramp) }], 4, 1));
    run(300);
    // The same samples: the cross-fade of the two generations makes no change.
    for (let i = 300; i < 600; i++) expect(out[i]).toBeCloseTo(ramp(i), 6);
    expect(segments(received)).toHaveLength(1);
  });

  test("the clock: each segment gives the exact sample that the processor played at each frame", () => {
    // The value of each sample is its index: the output says the position.
    const { send, run, out, received } = processor();
    const total = 4000;
    send(audio(1, [{ index: 0, start: 0, from: 0, samples: chapterOf(total, 0, (i) => i / 4096) }], total / RATE));
    send({ kind: "play", id: 1, at: 0, limit: total / RATE });
    run(500);
    send({ kind: "pause", id: 2 });
    run(100);
    send({ kind: "play", id: 3, at: 2, limit: total / RATE });
    run(300);
    send({ kind: "play", id: 4, at: 1, limit: total / RATE });
    run(300);
    const clock = segments(received);
    let checked = 0;
    for (const [frame, value] of out.entries()) {
      const segment = clock.findLast((s) => s.time <= frame / RATE);
      if (!segment?.moving || value === 0) continue;
      const at = segment.at + (frame / RATE - segment.time);
      // The sample at full gain is the sample of the position; during a fall or a rise, the
      // sample times the gain.
      const played = Math.round(at * RATE);
      const gain = value / (played / 4096);
      expect(gain).toBeGreaterThan(0);
      expect(gain).toBeLessThanOrEqual(1 + 1e-9);
      if (gain === 1) checked++;
      expect(Math.round(gain * F)).toBeCloseTo(gain * F, 6);
    }
    expect(checked).toBeGreaterThan(900);
  });

  test("a play at another place: each segment of the play is at its place, also the stop of the fall before it", () => {
    const { send, run, received } = processor();
    const total = 4000;
    send(audio(1, [level(total)], total / RATE));
    send({ kind: "play", id: 1, at: 0, limit: total / RATE });
    run(500);
    send({ kind: "play", id: 2, at: 2, limit: total / RATE });
    run(300);
    const played = segments(received).filter((s) => s.id === 2);
    expect(played.length).toBeGreaterThan(0);
    // The page reads the position of a play only from its own segments: none is at the old place.
    for (const segment of played) expect(segment.at).toBe(2);
    // The fall at the old place stops in a segment of the play before.
    expect(
      segments(received)
        .filter((s) => s.id === 1)
        .at(-1),
    ).toMatchObject({ moving: false });
  });

  test("a dropped chapter plays its tail under the position to its end", () => {
    const { send, run, out } = processor();
    const first = { index: 0, start: 0, from: 0, samples: chapterOf(100, 100, () => 0.25) };
    const second = { index: 1, start: 100, from: 0, samples: chapterOf(300, 0, () => 0.5) };
    send(audio(1, [first, second], 0.4));
    send({ kind: "play", id: 1, at: 0.15, limit: 0.4 });
    run(20);
    // The build drops chapter 0: its tail plays on under chapter 1.
    send(audio(1, [], 0.4, 0, [0]));
    run(100);
    expect(out.slice(20, 50)).toEqual(Array.from({ length: 30 }, () => 0.75));
    expect(out.slice(60, 100)).toEqual(Array.from({ length: 40 }, () => 0.5));
  });

  test("another output rate: the processor resamples, with no step and the clock of the video", () => {
    const { send, run, out, received } = processor(3 * RATE);
    const tone = toneOf(30, 0.5);
    send(audio(1, [{ index: 0, start: 0, from: 0, samples: chapterOf(3000, 0, tone) }], 3));
    send({ kind: "play", id: 1, at: 0.5, limit: 3 });
    run(3000);
    expect(largest(out)).toBeLessThan(0.02);
    expect(segments(received)).toEqual([{ kind: "segment", id: 1, generation: 1, time: 0, at: 0.5, moving: true }]);
    // One second of output is one second of the video: sample 600 of the output is sample 700,
    // within the ripple of the filter's passband.
    expect(out[600]).toBeCloseTo(tone(700), 4);
  });

  test.each([48_000, 44_100])(
    "the mix at 24 kHz in a context at %i Hz: the band of the mix stays, and no image comes",
    (rate) => {
      // Two tones of the mix, one at the top of its band. A line between two samples (the old
      // resampler) leaves an image of the tone at 11 kHz at 13 kHz, about 11 dB under it.
      const mix = 24_000;
      const tones = [1000, 11_000];
      const seconds = 0.5;
      const samples = Float32Array.from({ length: mix * seconds }, (_, i) =>
        tones.reduce((sum, f) => sum + 0.25 * Math.sin((2 * Math.PI * f * i) / mix), 0),
      );
      const { send, run, out } = processor(rate);
      send({
        kind: "audio",
        generation: 1,
        rate: mix,
        shift: 0,
        chapters: [{ index: 0, start: 0, from: 0, samples }],
        drop: [],
        limit: seconds,
      });
      send({ kind: "play", id: 1, at: 0, limit: seconds });
      run(Math.round(rate * seconds));
      // A part after the rise and before the end.
      const part = out.slice(Math.round(rate * 0.1), Math.round(rate * 0.4));
      const amplitude = (f: number): number => {
        let re = 0;
        let im = 0;
        let sum = 0;
        for (const [i, value] of part.entries()) {
          const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / part.length);
          re += value * w * Math.cos((2 * Math.PI * f * i) / rate);
          im += value * w * Math.sin((2 * Math.PI * f * i) / rate);
          sum += w;
        }
        return (2 * Math.hypot(re, im)) / sum;
      };
      const db = (f: number): number => 20 * Math.log10(amplitude(f) / 0.25);
      for (const f of tones) expect(Math.abs(db(f))).toBeLessThan(0.01);
      for (const f of tones) expect(db(mix - f)).toBeLessThan(-85);
    },
  );
});
