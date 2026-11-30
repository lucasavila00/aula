import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import type { Progress } from "@beff/lonim-cli/src/web/types.ts";
import type {
  AudioCapability,
  BuildCapability,
  ClockCapability,
  FilesCapability,
  SectionFiles,
} from "./capabilities.ts";
import { createPlayer, type View } from "./player.ts";

const noop = (): void => undefined;

/** Lets pending promise callbacks run. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** A WAV file of `seconds` of silence at 10 samples per second. */
const wav = (seconds: number): ArrayBuffer => {
  const bytes = new ArrayBuffer(44 + 2 * 10 * seconds);
  new DataView(bytes).setUint32(24, 10, true);
  return bytes;
};

/** A fake build and its files, a fake audio clock and a view that records what it shows. */
function setup(sections: number[]) {
  const progress: Progress[] = [];
  const seeks: number[] = [];
  const started: string[] = [];
  const shown: (number | null)[] = [];
  let wake = noop;
  let time = 0;
  const audio = { time: () => time, advance: (seconds: number) => (time += seconds) };
  const capabilities = Capabilities.create<AudioCapability | BuildCapability | ClockCapability | FilesCapability>({
    files: {
      videos: () => Promise.resolve([]),
      section: (_slug, index): Promise<SectionFiles> =>
        Promise.resolve({ wav: wav(sections[index] ?? 0), animation: { fr: 10, layers: [] } }),
    },
    build: {
      watch: () => Promise.resolve(),
      seek: (_slug, seconds) => {
        seeks.push(seconds);
        return Promise.resolve();
      },
      progress: () => Promise.resolve(progress.shift() ?? { building: true, step: "" }),
    },
    clock: { sleep: () => new Promise((resolve) => (wake = resolve)) },
    audio: {
      unlock: () => undefined,
      now: () => time,
      running: () => true,
      sound: (samples, rate) => ({
        duration: samples.length / rate,
        start: (when, offset) => {
          started.push(`${String(when)}+${String(offset)}`);
          return { stop: () => undefined };
        },
      }),
      volume: () => undefined,
    },
  });
  const view: View = {
    add: (_index, animation) => 10 * animation.fr,
    show: (index) => {
      shown.push(index);
    },
    clear: () => undefined,
    chapters: () => undefined,
    status: () => undefined,
    fail: (message) => {
      throw new Error(message);
    },
    build: () => undefined,
  };
  const player = createPlayer(capabilities, view);
  /** The next progress answer, then one poll. */
  const poll = async (answer: Progress): Promise<void> => {
    progress.push(answer);
    wake();
    await settle();
  };
  return { player, poll, seeks, started, shown, audio };
}

const timeline = (ready: boolean[]): Progress => ({
  building: !ready.every(Boolean),
  step: "",
  chapters: ready.map((isReady, index) => ({ title: `S${String(index)}`, start: 2 * index, ready: isReady })),
  duration: 2 * ready.length,
});

describe("the player", () => {
  test("plays built sections back to back and waits where the build has not reached", async () => {
    const { player, poll, started, audio } = setup([2, 2]);
    player.choose("a");
    await settle();
    expect(player.tick()?.playback).toBe("waiting");
    await poll(timeline([true, false]));
    expect(started).toEqual(["0.03+0"]);
    audio.advance(1.03);
    expect(player.tick()).toMatchObject({ now: 1, playback: "playing" });
    // Past the built part: the clock waits at the next section's start.
    audio.advance(1.5);
    expect(player.tick()).toMatchObject({ now: 2, playback: "waiting" });
    await poll(timeline([true, true]));
    expect(started.at(-1)).toBe("2.56+0");
    audio.advance(1.03);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(3);
    audio.advance(1.5);
    expect(player.tick()).toMatchObject({ now: 4, playback: "ended" });
  });

  test("a seek moves the clock, tells the build, and shows that section once built", async () => {
    const { player, poll, seeks, started, shown } = setup([2, 2, 2]);
    player.choose("a");
    await poll(timeline([false, false, false]));
    player.seek(4.5);
    await settle();
    expect(seeks).toEqual([4.5]);
    expect(player.tick()).toMatchObject({ now: 4.5, playback: "waiting" });
    expect(shown.at(-1)).toBeNull();
    await poll(timeline([false, false, true]));
    expect(started).toEqual(["0.03+0.5"]);
    player.tick();
    expect(shown.at(-1)).toBe(2);
  });
});
