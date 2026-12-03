import { describe, expect, test } from "vitest";

import { webAudio } from "./webaudio.ts";

interface GainEvent {
  kind: "set" | "ramp" | "target";
  value: number;
  at: number;
}

interface FakeGain {
  gain: {
    value: number;
    events: GainEvent[];
    setValueAtTime(value: number, at: number): void;
    linearRampToValueAtTime(value: number, at: number): void;
    setTargetAtTime(value: number, at: number, constant: number): void;
  };
  connect<T>(destination: T): T;
}

interface FakeSource {
  buffer: { duration: number; copyToChannel(source: Float32Array, channel: number): void } | null;
  started: { when: number; offset: number } | null;
  stopped: number | null;
  connect<T>(destination: T): T;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

function fakeContext(now = 16.001451247165534) {
  const gains: FakeGain[] = [];
  const sources: FakeSource[] = [];
  const context = {
    state: "running" as AudioContextState,
    currentTime: now,
    sampleRate: 44_100,
    destination: {},
    addEventListener: () => {},
    resume: () => Promise.resolve(),
    createGain: (): FakeGain => {
      const events: GainEvent[] = [];
      const node: FakeGain = {
        gain: {
          // A real GainNode starts at 1.
          value: 1,
          events,
          setValueAtTime: (value, at) => {
            events.push({ kind: "set", value, at });
          },
          linearRampToValueAtTime: (value, at) => {
            events.push({ kind: "ramp", value, at });
          },
          setTargetAtTime: (value, at) => {
            events.push({ kind: "target", value, at });
          },
        },
        connect: (destination) => destination,
      };
      gains.push(node);
      return node;
    },
    createBuffer: (_channels: number, length: number, rate: number) => ({
      duration: length / rate,
      copyToChannel: () => {},
    }),
    createBufferSource: (): FakeSource => {
      const source: FakeSource = {
        buffer: null,
        started: null,
        stopped: null,
        connect: (destination) => destination,
        start: (when = 0, offset = 0) => {
          source.started = { when, offset };
        },
        stop: (when = 0) => {
          source.stopped = when;
        },
      };
      sources.push(source);
      return source;
    },
  };
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake of the AudioContext subset that webAudio uses
    context: context as unknown as AudioContext,
    gains,
    sources,
  };
}

describe("webAudio", () => {
  test("a voice starts with gain 0 so no sample before setValueAtTime plays at full level (#515)", () => {
    const fake = fakeContext();
    const audio = webAudio(() => fake.context);
    const sound = audio.sound(new Float32Array(24_000), 24_000);
    const when = fake.context.currentTime + 0.1;
    sound.start(when, 0.25, 0.01);

    // gains[0] is the master gain; gains[1] is the voice's gain.
    const voice = fake.gains[1];
    expect(voice).toBeDefined();
    expect(voice?.gain.value).toBe(0);
    expect(voice?.gain.events).toEqual([
      { kind: "set", value: 0, at: when },
      { kind: "ramp", value: 1, at: when + 0.01 },
    ]);
    expect(fake.sources[0]?.started).toEqual({ when, offset: 0.25 });
  });
});
