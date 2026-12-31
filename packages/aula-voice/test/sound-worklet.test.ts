import { describe, expect, test } from "vitest";

import { type FromOutput, serveSound, type SoundPiece, type ToOutput } from "../src/sound-worklet.ts";

// The processor of the sound, in Node: the test calls `process()` with fake globals of
// the audio worklet scope (`sampleRate`, `currentFrame`) and a fake port. No AudioContext, so no
// sound goes to the speakers.

/** The rate of the output in most cases: 1000 samples a second. So a fade of 0.01 s is 10 samples, and a cross-fade of 0.05 s
 * is 50. */
const RATE = 1000;
const F = 10;
const C = 50;
/** The frames of one block of the audio thread. */
const BLOCK = 128;

/** A processor on fake globals: `send` gives it a message, `run` renders `count` samples. */
function processor(rate: number) {
  const received: FromOutput[] = [];
  const listeners: ((event: MessageEvent<ToOutput>) => void)[] = [];
  const made: { process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean }[] = [];
  const scope = {
    sampleRate: rate,
    currentFrame: 0,
    AudioWorkletProcessor: class {
      readonly port = {
        addEventListener: (_type: "message", listener: (event: MessageEvent<ToOutput>) => void) => {
          listeners.push(listener);
        },
        start: () => undefined,
        postMessage: (message: FromOutput) => {
          received.push(message);
        },
      };
    },
    registerProcessor: (_name: string, Processor: new () => (typeof made)[number]) => {
      made.push(new Processor());
    },
  };
  serveSound(scope);
  /** Every sample that it made, from frame 0. */
  const out: number[] = [];
  return {
    received,
    out,
    send: (message: ToOutput) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the processor reads only `data`
      const event = { data: message } as MessageEvent<ToOutput>;
      for (const listener of listeners) listener(event);
    },
    /** Renders `count` samples, in blocks. */
    run: (count: number) => {
      for (let left = count; left > 0; left -= BLOCK) {
        const block = new Float32Array(Math.min(BLOCK, left));
        made[0]?.process([], [[block]]);
        out.push(...block);
        scope.currentFrame += block.length;
      }
    },
    frame: () => scope.currentFrame,
  };
}

/** The audio of a piece: `length` samples with `value(i)`. */
const samplesOf = (length: number, value: (i: number) => number): Float32Array<ArrayBuffer> =>
  Float32Array.from({ length }, (_, i) => value(i));

/** Audio of generation `generation`: the pieces, the limit, and the pieces that it drops. */
const audio = (
  generation: number,
  pieces: SoundPiece[],
  limit: number,
  drop: number[],
): Extract<ToOutput, { kind: "audio" }> => ({
  kind: "audio",
  generation,
  rate: RATE,
  pieces,
  drop,
  limit,
});

/** One piece of `samples` samples of value 1 (the level of the output is the gain). */
const level = (samples: number): SoundPiece => ({ index: 0, start: 0, samples: new Float32Array(samples).fill(1) });

/** One piece of 5000 samples of value `value`. */
const steady = (value: number): SoundPiece[] => [{ index: 0, start: 0, samples: new Float32Array(5000).fill(value) }];

/** Three pieces of 200 samples of value `value`, one after the other. */
const place = (value: number): SoundPiece[] =>
  [0, 1, 2].map((index) => ({ index, start: 200 * index, samples: samplesOf(200, () => value) }));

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
const segments = (received: FromOutput[]) =>
  received.filter((m): m is Extract<FromOutput, { kind: "segment" }> => m.kind === "segment");

describe("the processor of the sound", () => {
  test("pieces next to each other: the output is their samples, sample for sample", () => {
    const tone = toneOf(9, 0.3);
    const lengths = [300, 200, 250];
    const { send, run, out } = processor(RATE);
    let end = 0;
    const pieces = lengths.map((length, index) => {
      const start = end;
      end += length;
      return { index, start, samples: samplesOf(length, (i) => tone(start + i)) };
    });
    send(audio(1, pieces, end, []));
    send({ kind: "play", id: 1, at: 0, limit: end });
    run(end + 200);
    // The gain rises in the first `F` samples and falls in the last `F` before the end.
    for (let i = 0; i < end; i++) {
      const gain = Math.min(i + 1, F, end - i);
      expect(out[i]).toBe(Math.fround((Math.fround(tone(i)) * gain) / F));
    }
    expect(out.slice(end)).toEqual(Array.from({ length: 200 }, () => 0));
  });

  test("pause, play, seek and a play at the start, also during a fall or a rise: no step larger than the samples and the slope", () => {
    const length = 5000;
    const tone = toneOf(20, 0.5);
    const samples = samplesOf(length, tone);
    const { send, run, out } = processor(RATE);
    send(audio(1, [{ index: 0, start: 0, samples }], length, []));
    send({ kind: "play", id: 1, at: 0, limit: length });
    run(300);
    // A pause, and a play during its fall.
    send({ kind: "pause", id: 2 });
    run(4);
    send({ kind: "play", id: 3, at: 500, limit: length });
    run(300);
    // A seek during the rise.
    send({ kind: "play", id: 4, at: 2000, limit: length });
    run(5);
    send({ kind: "play", id: 5, at: 3000, limit: length });
    run(300);
    // A play at another place during a fall of a pause.
    send({ kind: "pause", id: 6 });
    run(7);
    send({ kind: "play", id: 7, at: 1000, limit: length });
    run(300);
    const step = Math.max(...Array.from({ length }, (_, i) => Math.abs(tone(i + 1) - tone(i))));
    expect(largest(out)).toBeLessThanOrEqual(step + 0.5 / F + 1e-6);
  });

  test("each fall and each rise is exactly `FADE` long", () => {
    const { send, run, out } = processor(RATE);
    send(audio(1, [level(10_000)], 10_000, []));
    send({ kind: "play", id: 1, at: 0, limit: 10_000 });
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
    send({ kind: "play", id: 3, at: 1000, limit: 10_000 });
    run(100);
    send({ kind: "play", id: 4, at: 5000, limit: 10_000 });
    run(100);
    const seek = out.slice(300, 300 + 2 * F);
    expect(seek.slice(0, F)).toEqual(f32(Array.from({ length: F }, (_, i) => (F - 1 - i) / F)));
    expect(seek.slice(F - 1, 2 * F)).toEqual(f32(Array.from({ length: F + 1 }, (_, i) => i / F)));
  });

  test("the limit: the sound is 0 exactly at the limit, it says that it stalled, and it rises again when the limit moves", () => {
    const { send, run, out, received } = processor(RATE);
    const limit = 500;
    send(audio(1, [level(2000)], limit, []));
    send({ kind: "play", id: 1, at: 0, limit });
    run(700);
    // The gain falls to reach 0 at the limit: the sample `k` before the limit has gain k / F.
    for (let k = 1; k <= F; k++) expect(out[limit - k]).toBe(Math.fround(k / F));
    expect(out.slice(limit)).toEqual(Array.from({ length: 200 }, () => 0));
    expect(received.filter((m) => m.kind === "stalled")).toEqual([
      { kind: "stalled", id: 1, generation: 1, at: limit },
    ]);
    expect(segments(received).at(-1)).toMatchObject({ time: limit / RATE, at: limit, moving: false });
    // The next piece is made: the limit moves, and the sound rises from the limit.
    send(audio(1, [], 1000, []));
    run(100);
    expect(out.slice(700, 700 + F)).toEqual(f32(Array.from({ length: F }, (_, i) => (i + 1) / F)));
    expect(segments(received).at(-1)).toMatchObject({ time: 0.7, at: limit, moving: true });
  });

  test("new samples after the limit do not change the output before the limit", () => {
    const tone = toneOf(13, 0.4);
    const run = (more: boolean): number[] => {
      const it = processor(RATE);
      const samples = samplesOf(600, tone);
      it.send(audio(1, [{ index: 0, start: 0, samples }], 600, []));
      it.send({ kind: "play", id: 1, at: 0, limit: 600 });
      it.run(300);
      // The piece after the limit.
      if (more) it.send(audio(1, [{ index: 1, start: 600, samples: samplesOf(400, () => 1) }], 600, []));
      it.run(300);
      return it.out;
    };
    expect(run(true).slice(0, 600)).toEqual(run(false).slice(0, 600));
  });

  test("a new generation: a cross-fade of `CROSS` at its place", () => {
    const { send, run, out, received } = processor(RATE);
    send(audio(1, [level(5000)], 5000, []));
    send({ kind: "play", id: 1, at: 0, limit: 5000 });
    run(200);
    // Another voice: the samples are 0.5 now, from the same place.
    send(audio(2, [{ index: 0, start: 0, samples: new Float32Array(5000).fill(0.5) }], 5000, []));
    run(200);
    const cross = out.slice(200, 200 + C + 1);
    expect(cross).toEqual(
      Array.from({ length: C + 1 }, (_, i) => Math.fround(i < C ? 0.5 * (i / C) + (C - i) / C : 0.5)),
    );
    expect(out.slice(200 + C)).toEqual(Array.from({ length: 200 - C }, () => 0.5));
    // The clock goes on with no new segment: the place of the sound is the same.
    expect(segments(received)).toEqual([{ kind: "segment", id: 1, generation: 1, time: 0, at: 0, moving: true }]);
  });

  test("a new generation during a cross-fade: the sound of the two generations before it fades out, with no jump", () => {
    const { send, run, out } = processor(RATE);
    send(audio(1, steady(0.5), 5000, []));
    send({ kind: "play", id: 1, at: 0, limit: 5000 });
    run(200);
    send(audio(2, steady(-0.5), 5000, []));
    run(10);
    send(audio(3, steady(0.25), 5000, []));
    run(200);
    // Two cross-fades at one time: each one moves the output by at most 1 / C of the distance of its two sounds.
    expect(largest(out.slice(F))).toBeLessThanOrEqual(2 / C);
    expect(out.slice(210 + C)).toEqual(Array.from({ length: 200 - C }, () => 0.25));
  });

  test("a new generation with the same sound at another place: the processor goes on there", () => {
    const { send, run, out, received } = processor(RATE);
    send(audio(1, [{ index: 0, start: 0, samples: samplesOf(3000, ramp) }], 3000, []));
    send({ kind: "play", id: 1, at: 0, limit: 3000 });
    run(300);
    // The new generation has the same samples 1000 samples later.
    const later = audio(2, [{ index: 1, start: 1000, samples: samplesOf(3000, ramp) }], 4000, []);
    send({ ...later, from: { scale: 1, shift: 1000 } });
    run(300);
    // The same samples: the cross-fade of the two generations makes no change.
    for (let i = 300; i < 600; i++) expect(out[i]).toBeCloseTo(ramp(i), 6);
    expect(segments(received)).toHaveLength(1);
    // The same words in half the samples: the clock says the new place.
    send({ ...audio(3, steady(0.25), 5000, []), from: { scale: 0.5, shift: 100 } });
    run(100);
    expect(segments(received)[1]).toEqual({ kind: "segment", id: 1, generation: 3, time: 0.6, at: 900, moving: true });
  });

  test("the clock: each segment gives the exact sample that the processor played at each frame", () => {
    // The value of each sample is its index: the output says the place.
    const { send, run, out, received } = processor(RATE);
    const total = 4000;
    send(audio(1, [{ index: 0, start: 0, samples: samplesOf(total, (i) => i / 4096) }], total, []));
    send({ kind: "play", id: 1, at: 0, limit: total });
    run(500);
    send({ kind: "pause", id: 2 });
    run(100);
    send({ kind: "play", id: 3, at: 2000, limit: total });
    run(300);
    send({ kind: "play", id: 4, at: 1000, limit: total });
    run(300);
    const clock = segments(received);
    let checked = 0;
    for (const [frame, value] of out.entries()) {
      const segment = clock.findLast((s) => s.time <= frame / RATE);
      if (!segment?.moving || value === 0) continue;
      // The sample at full gain is the sample of the place; during a fall or a rise, the
      // sample times the gain.
      const played = segment.at + frame - Math.round(segment.time * RATE);
      const gain = value / (played / 4096);
      expect(gain).toBeGreaterThan(0);
      expect(gain).toBeLessThanOrEqual(1 + 1e-9);
      if (gain === 1) checked++;
      expect(Math.round(gain * F)).toBeCloseTo(gain * F, 6);
    }
    expect(checked).toBeGreaterThan(900);
  });

  test("a play at another place: each segment of the play is at its place, also the stop of the fall before it", () => {
    const { send, run, received } = processor(RATE);
    const total = 4000;
    send(audio(1, [level(total)], total, []));
    send({ kind: "play", id: 1, at: 0, limit: total });
    run(500);
    send({ kind: "play", id: 2, at: 2000, limit: total });
    run(300);
    const played = segments(received).filter((s) => s.id === 2);
    expect(played.length).toBeGreaterThan(0);
    // The page reads the place of a play only from its own segments: none is at the old place.
    for (const segment of played) expect(segment.at).toBe(2000);
    // The fall at the old place stops in a segment of the play before.
    expect(
      segments(received)
        .filter((s) => s.id === 1)
        .at(-1),
    ).toMatchObject({ moving: false });
  });

  test("a dropped piece plays its samples under the place to its end", () => {
    const { send, run, out } = processor(RATE);
    const first = { index: 0, start: 0, samples: samplesOf(200, () => 0.25) };
    const second = { index: 1, start: 200, samples: samplesOf(200, () => 0.5) };
    send(audio(1, [first, second], 400, []));
    send({ kind: "play", id: 1, at: 150, limit: 400 });
    run(20);
    send(audio(1, [], 400, [0]));
    run(100);
    expect(out.slice(20, 50)).toEqual(Array.from({ length: 30 }, () => 0.25));
    expect(out.slice(50, 100)).toEqual(Array.from({ length: 50 }, () => 0.5));
  });

  // After a pause or a jump, the page sends the sound of the new place while the sound of the old place still falls. The
  // old place is in piece 0, and each case starts the fall `left` samples before piece 1. The messages of `during` come one
  // after the other, with some samples between them.
  test.each<{ name: string; during: ToOutput[]; slope: number }>([
    {
      name: "a pause, then a jump back that drops the old place",
      during: [{ kind: "pause", id: 2 }, audio(1, [], 50, [0, 1, 2])],
      slope: 1 / F,
    },
    {
      name: "a play at a place before it, then the old place is dropped",
      during: [audio(1, [], 50, []), { kind: "play", id: 2, at: 0, limit: 50 }, audio(1, [], 50, [1, 2])],
      slope: 1 / F,
    },
    {
      name: "a jump back that drops the old place, then a new generation",
      during: [{ kind: "pause", id: 2 }, audio(1, [], 50, [0, 1, 2]), audio(2, [], 50, [])],
      slope: 1 / F,
    },
    {
      name: "a jump, then other samples for the old place",
      during: [{ kind: "pause", id: 2 }, audio(1, place(-0.5), 50, [])],
      slope: 1 / F + 2 / C,
    },
  ])("the fall of the old place has no step: $name", ({ during, slope }) => {
    for (const between of [0, 1, 4])
      for (let left = 0; left <= F + C; left++) {
        const { send, run, out } = processor(RATE);
        send(audio(1, place(0.5), 600, []));
        send({ kind: "play", id: 1, at: 100, limit: 600 });
        run(100 - left);
        for (const message of during) {
          // A message moves its samples to the processor: each case has its own.
          send(structuredClone(message));
          run(between);
        }
        run(100);
        expect(largest(out), `${String(left)} samples before piece 1, ${String(between)} between`).toBeLessThanOrEqual(
          0.5 * slope + 1e-6,
        );
      }
  });

  test("audio at another rate than the output is an error: the processor does not resample", () => {
    const { send } = processor(3 * RATE);
    expect(() => {
      send(audio(1, [level(100)], 100, []));
    }).toThrow("The sound has 1000 samples a second, and the audio context plays 3000.");
  });
});
