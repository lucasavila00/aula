import { describe, expect, test } from "vitest";

import type { FromOutput, SoundOutput, ToOutput } from "@beff/aula-voice/prepared";

import { feed } from "../src/feed.ts";
import type { HeardPiece } from "../src/saved/state.ts";
import { soundProcessor } from "./fixtures/sound.ts";

/** The audio of a page whose context plays at `rate`: it keeps what the page sends. */
function audioAt(rate: number): { audio: SoundOutput; sent: ToOutput[] } {
  const sent: ToOutput[] = [];
  const audio: SoundOutput = {
    resume: () => Promise.resolve(),
    loaded: () => Promise.resolve(),
    close: () => Promise.resolve(),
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

/** The pieces of 15 samples from `first` to before `end`, each at the level `level`. */
const pieces = (first: number, end: number, level: number): Map<number, HeardPiece> =>
  new Map(
    Array.from({ length: end - first }, (_, i) => {
      const index = first + i;
      const samples = new Float32Array(15).fill(level);
      return [index, { index, start: index * 15, samples, part: { start: index / 2, end: (index + 1) / 2 } }];
    }),
  );

/** The audio messages of `sent`. */
const audios = (sent: ToOutput[]): Extract<ToOutput, { kind: "audio" }>[] =>
  sent.filter((m): m is Extract<ToOutput, { kind: "audio" }> => m.kind === "audio");

/** The feed on the real processor of the output, at 1000 samples a second: what it plays, and each message of the output in
 * video seconds. */
function played() {
  const heard: (FromOutput & { speed: number })[] = [];
  const out: number[] = [];
  const { audio, sent } = audioAt(1000);
  const sound = feed(audio);
  const processor = soundProcessor(1000, (message) => {
    heard.push({ ...message, ...sound.heard(message) });
  });
  return {
    sound,
    heard,
    out,
    /** Plays `count` samples, in blocks, after the messages of the page. */
    run: (count: number): number[] => {
      for (const message of sent.splice(0)) processor.send(message);
      const from = out.length;
      for (let left = count; left > 0; left -= 128) out.push(...processor.render(Math.min(128, left)));
      return out.slice(from);
    },
  };
}

/** Pieces one after the other, each with the value of its samples and their number. */
function rows(...lengths: [value: (i: number) => number, count: number][]): Map<number, HeardPiece> {
  let start = 0;
  return new Map(
    lengths.map(([value, count], index) => {
      const samples = Float32Array.from({ length: count }, (_, i) => value(i));
      const piece = { index, start, samples, part: { start: 0, end: 0 } };
      start += count;
      return [index, piece];
    }),
  );
}

describe("feed", () => {
  test("new pieces after the limit go in the same generation, and a state that changes nothing sends nothing", () => {
    const { audio, sent } = audioAt(30);
    const send = feed(audio);
    const first = pieces(0, 2, 1);
    send.sync(first, 1, 0, 1);
    const more = new Map([...first, ...pieces(2, 4, 1)]);
    send.sync(more, 1, 0, 2);
    const last = audios(sent).at(-1);
    expect(last).toMatchObject({ generation: 1, limit: 60 });
    expect(last?.pieces.map(({ index, start }) => [index, start])).toEqual([
      [2, 30],
      [3, 45],
    ]);
    const count = sent.length;
    send.sync(new Map(more), 1, 0, 2);
    expect(sent.length).toBe(count);
    // A piece that the paint worker dropped.
    more.delete(0);
    send.sync(new Map(more), 1, 1, 2);
    expect(audios(sent).at(-1)).toMatchObject({ generation: 1, pieces: [], drop: [0] });
  });

  test("a change of samples that the output can play starts a new generation, with every piece", () => {
    const { audio, sent } = audioAt(30);
    const send = feed(audio);
    send.sync(pieces(0, 2, 1), 1, 0, 1);
    send.sync(pieces(0, 2, 0.5), 1, 0, 1);
    expect(audios(sent).map((m) => [m.generation, m.pieces.length])).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  test("a new speed is a new generation, and at speed 2 a sample is 2 / rate seconds", () => {
    const { audio, sent } = audioAt(30);
    const send = feed(audio);
    send.sync(pieces(0, 4, 1), 1, 0, 2);
    const fast = pieces(0, 2, 1);
    send.sync(fast, 2, 0, 2);
    expect(audios(sent).map((m) => [m.generation, m.limit, m.from?.scale, m.from?.shift])).toEqual([
      [1, 60, 1, 0],
      [2, 30, 0.5, 0],
    ]);
    // Piece 2 starts at sample 30 of the sound: video second 2, at the limit.
    send.sync(new Map([...fast, ...pieces(2, 3, 1)]), 2, 0, 3);
    expect(audios(sent).at(-1)).toMatchObject({ generation: 2, limit: 45 });
    expect(
      audios(sent)
        .at(-1)
        ?.pieces.map(({ index }) => index),
    ).toEqual([2]);
  });

  test("at speed 2 a chapter plays in half its real time: the clock moves 2 video seconds a second, at the sample of the position", () => {
    // A chapter of 4 video seconds at speed 2: its stretched sound has 2000 samples, whose value says their index. Its next
    // chapter starts at video second 4: sample 2000.
    const { sound, run, out, heard } = played();
    sound.sync(rows([(i) => i / 4096, 2000], [() => -1, 1000]), 2, 1, 5);
    sound.play({ id: 1, at: 1, limit: 5 });
    run(3000);
    expect(heard[0]).toMatchObject({ kind: "segment", at: 1, moving: true, speed: 2, time: 0 });
    // Video second 1 is sample 500 of the stretched sound: the output starts there, and plays a sample of it for each output
    // sample.
    for (let frame = 10; frame < 1000; frame++) expect(out[frame]).toBeCloseTo((500 + frame) / 4096, 6);
    // The rest of the first chapter (video seconds 1 to 4) took 1.5 s; the second chapter starts at output frame 1500.
    expect(out[1499]).toBeCloseTo(1999 / 4096, 6);
    expect(out[1500]).toBe(-1);
    // The limit (video second 5) is sample 2500: the sound stops there, 2 s after the start.
    expect(heard.find((m) => m.kind === "stalled")).toMatchObject({ at: 5 });
    expect(out[1999]).toBeCloseTo(-0.1, 6);
    expect(out[2000]).toBe(0);
  });

  test("a new speed: a cross-fade at the same video second", () => {
    const { sound, run, out, heard } = played();
    // The same sound at speed 1 (4000 samples of value 0.5) and at speed 2 (2000 samples of 0.5).
    sound.sync(rows([() => 0.5, 4000]), 1, 0, 4);
    sound.play({ id: 1, at: 0, limit: 4 });
    run(1000);
    sound.sync(rows([() => 0.5, 2000]), 2, 1, 4);
    run(500);
    // The same level through the cross-fade: no gap and no step.
    for (let i = 10; i < 1500; i++) expect(out[i]).toBeCloseTo(0.5, 6);
    // The new generation is at video second 1, and its clock moves 2 seconds a second.
    expect(heard).toMatchObject([
      { kind: "segment", time: 0, at: 0, speed: 1 },
      { kind: "segment", time: 1, at: 1, speed: 2 },
    ]);
    expect(() => {
      sound.sync(rows(), Number.NaN, 1, 4);
    }).toThrow("the speed of the sound is NaN");
  });

  test("a voice that moves the timeline: the output goes on in the same word, and a stall at the limit is exactly there", () => {
    const { sound, run, out, heard } = played();
    // The limits are between two samples: a stall that is a part of a sample before the limit is no stall for the player.
    const limit = 0.4004;
    sound.sync(rows([(i) => i / 4096, 3000]), 1, 0, limit);
    sound.play({ id: 1, at: 0, limit });
    run(300);
    sound.shift(1);
    sound.sync(rows([() => 0, 1000], [(i) => i / 4096, 3000]), 1, 1.3, 1 + limit);
    for (const [i, value] of run(50).entries()) expect(value).toBeCloseTo((300 + i) / 4096, 6);
    run(200);
    expect(out[400]).toBe(0);
    expect(heard.at(-1)).toMatchObject({ kind: "stalled", at: 1 + limit });
  });
});
