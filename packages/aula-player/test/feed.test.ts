import { describe, expect, test } from "vitest";

import type { FromOutput, SoundOutput, ToOutput } from "@beff/aula-voice/prepared";

import { feed } from "../src/feed.ts";
import type { HeardPiece } from "../src/saved/state.ts";
import { bytesOf, fakeSound } from "./fixtures/sound.ts";

/** The audio of a page: it keeps what the page sends. */
function keptAudio(): { audio: SoundOutput; sent: ToOutput[] } {
  const sent: ToOutput[] = [];
  const audio: SoundOutput = {
    resume: () => Promise.resolve(),
    loaded: () => Promise.resolve(),
    close: () => undefined,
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
  };
  return { audio, sent };
}

/** The samples of a piece: half a second. */
const HALF = 24_000;

/** The pieces of half a second from `first` to before `end`, each at the level `level`. */
const pieces = (first: number, end: number, level: number): Map<number, HeardPiece> =>
  new Map(
    Array.from({ length: end - first }, (_, i) => {
      const index = first + i;
      const bytes = bytesOf(new Float32Array(HALF).fill(level));
      return [
        index,
        { index, start: index * HALF, length: HALF, bytes, part: { start: index / 2, end: (index + 1) / 2 } },
      ];
    }),
  );

/** The audio messages of `sent`. */
const audios = (sent: ToOutput[]): Extract<ToOutput, { kind: "audio" }>[] =>
  sent.filter((m): m is Extract<ToOutput, { kind: "audio" }> => m.kind === "audio");

/** The samples in a millisecond. */
const MS = 48;

/** The feed on the fake output: the first sample that it plays in each millisecond, and each message of the output in video
 * seconds. */
function played() {
  const heard: {
    kind: FromOutput["kind"];
    time?: number | null | undefined;
    moving?: boolean | null | undefined;
    at: number;
    speed: number;
  }[] = [];
  const out: number[] = [];
  const { audio, sent } = keptAudio();
  const sound = feed(audio);
  const processor = fakeSound((message) => {
    if (message.kind === "segment" || message.kind === "stalled") heard.push({ ...message, ...sound.heard(message) });
  });
  return {
    sound,
    heard,
    out,
    /** Plays `count` milliseconds, after the messages of the page. */
    run: (count: number): number[] => {
      for (const message of sent.splice(0)) processor.send(message);
      const from = out.length;
      for (let i = 0; i < count; i++) out.push(processor.render(MS)[0] ?? NaN);
      return out.slice(from);
    },
  };
}

/** Pieces one after the other, each with its value in each millisecond and their number. */
function rows(...lengths: [value: (i: number) => number, count: number][]): Map<number, HeardPiece> {
  let start = 0;
  return new Map(
    lengths.map(([value, count], index) => {
      const samples = Float32Array.from({ length: count * MS }, (_, i) => value(Math.floor(i / MS)));
      const piece = { index, start, length: samples.length, bytes: bytesOf(samples), part: { start: 0, end: 0 } };
      start += samples.length;
      return [index, piece];
    }),
  );
}

describe("feed", () => {
  test("new pieces after the limit go in the same generation, and a state that changes nothing sends nothing", () => {
    const { audio, sent } = keptAudio();
    const send = feed(audio);
    const first = pieces(0, 2, 1);
    send.sync(first, 1, 0, 1, false);
    const more = new Map([...first, ...pieces(2, 4, 1)]);
    send.sync(more, 1, 0, 2, false);
    const last = audios(sent).at(-1);
    expect(last).toMatchObject({ generation: 1, limit: 4 * HALF });
    expect(last?.pieces.map(({ index, start }) => [index, start])).toEqual([
      [2, 2 * HALF],
      [3, 3 * HALF],
    ]);
    const count = sent.length;
    send.sync(new Map(more), 1, 0, 2, false);
    expect(sent.length).toBe(count);
    // A piece that the paint worker dropped.
    more.delete(0);
    send.sync(new Map(more), 1, 1, 2, false);
    expect(audios(sent).at(-1)).toMatchObject({ generation: 1, pieces: [], drop: [0] });
  });

  test("a change of samples that the output can play starts a new generation, with every piece", () => {
    const { audio, sent } = keptAudio();
    const send = feed(audio);
    send.sync(pieces(0, 2, 1), 1, 0, 1, false);
    send.sync(pieces(0, 2, 0.5), 1, 0, 1, false);
    expect(audios(sent).map((m) => [m.generation, m.pieces.length])).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  test("a new speed is a new generation, and at speed 2 a second of the sound is 2 video seconds", () => {
    const { audio, sent } = keptAudio();
    const send = feed(audio);
    send.sync(pieces(0, 4, 1), 1, 0, 2, false);
    const fast = pieces(0, 2, 1);
    send.sync(fast, 2, 0, 2, false);
    expect(audios(sent).map((m) => [m.generation, m.limit, m.from?.scale, m.from?.shift])).toEqual([
      [1, 4 * HALF, 1, 0],
      [2, 2 * HALF, 0.5, 0],
    ]);
    // Piece 2 starts at second 1 of the sound: video second 2, at the limit.
    send.sync(new Map([...fast, ...pieces(2, 3, 1)]), 2, 0, 3, false);
    expect(audios(sent).at(-1)).toMatchObject({ generation: 2, limit: 3 * HALF });
    expect(
      audios(sent)
        .at(-1)
        ?.pieces.map(({ index }) => index),
    ).toEqual([2]);
  });

  test("at speed 2 a chapter plays in half its real time: the clock moves 2 video seconds a second, at the sample of the position", () => {
    // A chapter of 4 video seconds at speed 2: its stretched sound has 2000 milliseconds, whose value says their index. Its next
    // chapter starts at video second 4: millisecond 2000.
    const { sound, run, out, heard } = played();
    sound.sync(rows([(i) => i / 4096, 2000], [() => -1, 500]), 2, 1, 5, true);
    sound.play({ id: 1, at: 1 });
    run(3000);
    expect(heard.find((one) => one.kind === "segment" && one.moving)).toMatchObject({
      kind: "segment",
      at: 1,
      moving: true,
      speed: 2,
      time: 0,
    });
    // Video second 1 is millisecond 500 of the stretched sound: the output starts there, and plays it at its own
    // pace.
    for (let frame = 10; frame < 1000; frame++) expect(out[frame]).toBeCloseTo((500 + frame) / 4096, 6);
    // The rest of the first chapter (video seconds 1 to 4) took 1.5 s; the second chapter starts there.
    expect(out[1499]).toBeCloseTo(1999 / 4096, 6);
    expect(out[1500]).toBe(-1);
    // The limit (video second 5) is millisecond 2500: the sound stops there, 2 s after the start.
    expect(heard.find((m) => m.kind === "stalled")).toMatchObject({ at: 5 });
    expect(out[1999]).toBe(-1);
    expect(out[2000]).toBe(0);
  });

  test("a new speed: the sound goes on at the same video second", () => {
    const { sound, run, out, heard } = played();
    // The same sound at speed 1 (4 s of value 0.5) and at speed 2 (2 s of 0.5).
    sound.sync(rows([() => 0.5, 4000]), 1, 0, 4, false);
    sound.play({ id: 1, at: 0 });
    run(1000);
    sound.sync(rows([() => 0.5, 2000]), 2, 1, 4, false);
    run(500);
    // The same level: no gap and no step.
    for (let i = 10; i < 1500; i++) expect(out[i]).toBeCloseTo(0.5, 6);
    // The new generation is at video second 1, and its clock moves 2 seconds a second.
    expect(heard.filter((one) => one.kind === "segment" && one.moving)).toMatchObject([
      { kind: "segment", time: 0, at: 0, speed: 1 },
      { kind: "segment", time: 1, at: 1, speed: 2 },
    ]);
    expect(() => {
      sound.sync(rows(), Number.NaN, 1, 4, false);
    }).toThrow("the speed of the sound is NaN");
  });

  test("a voice that moves the timeline: the output goes on in the same word, and a stall at the limit is exactly there", () => {
    const { sound, run, out, heard } = played();
    const limit = 0.4;
    const word = (i: number): number => i / 4096;
    sound.sync(rows([word, 400], [word, 2600]), 1, 0, limit, false);
    sound.play({ id: 1, at: 0 });
    run(300);
    sound.shift(1);
    sound.sync(rows([() => 0, 1000], [word, 400], [word, 2600]), 1, 1.3, 1 + limit, false);
    for (const [i, value] of run(50).entries()) expect(value).toBeCloseTo((300 + i) / 4096, 6);
    run(200);
    expect(out[400]).toBe(0);
    expect(heard.at(-1)?.kind).toBe("stalled");
    expect(heard.at(-1)?.at).toBeCloseTo(1 + limit, 6);
  });
});
