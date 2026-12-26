import { describe, expect, test } from "vitest";

import type { AudioLike } from "../src/capabilities.ts";
import { feed } from "../src/feed.ts";
import type { HeardPiece } from "../src/saved/state.ts";
import type { ToProcessor } from "../src/worklet.ts";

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
const audios = (sent: ToProcessor[]): Extract<ToProcessor, { kind: "audio" }>[] =>
  sent.filter((m): m is Extract<ToProcessor, { kind: "audio" }> => m.kind === "audio");

describe("feed", () => {
  test("new pieces after the limit go in the same generation, and a state that changes nothing sends nothing", () => {
    const { audio, sent } = audioAt(30);
    const send = feed(audio);
    const first = pieces(0, 2, 1);
    send.sync(first, 1, 0, 1);
    const more = new Map([...first, ...pieces(2, 4, 1)]);
    send.sync(more, 1, 0, 2);
    const last = audios(sent).at(-1);
    expect(last).toMatchObject({ generation: 1, limit: 2 });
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

  test("a change of samples that the processor can play starts a new generation, with every piece", () => {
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
    expect(audios(sent).map((m) => [m.generation, m.speed, m.shift])).toEqual([
      [1, 1, 0],
      [2, 2, 0],
    ]);
    // Piece 2 starts at sample 30 of the sound: video second 2, at the limit.
    send.sync(new Map([...fast, ...pieces(2, 3, 1)]), 2, 0, 3);
    expect(audios(sent).at(-1)).toMatchObject({ generation: 2, speed: 2 });
    expect(
      audios(sent)
        .at(-1)
        ?.pieces.map(({ index }) => index),
    ).toEqual([2]);
  });
});
