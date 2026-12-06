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
  const listeners = new Set<() => void>();
  let state: string = "running";
  const resumes: { at: string; resolve: () => void; reject: (error: unknown) => void }[] = [];
  const context = {
    get state(): string {
      return state;
    },
    currentTime: now,
    sampleRate: 44_100,
    destination: {},
    addEventListener: (type: string, listener: () => void, options?: { once?: boolean }) => {
      if (type !== "statechange") return;
      const run = (): void => {
        if (options?.once) listeners.delete(run);
        listener();
      };
      listeners.add(run);
    },
    removeEventListener: (type: string, listener: () => void) => {
      if (type === "statechange") listeners.delete(listener);
    },
    resume: (): Promise<void> =>
      new Promise((resolve, reject) => {
        resumes.push({ at: state, resolve, reject });
      }),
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
    resumes,
    setState: (next: string) => {
      state = next;
      // A copy: a `once` listener removes itself while this loop runs.
      for (const listener of Array.from(listeners)) listener();
    },
  };
}

/** Flushes microtasks from `await` of resume's state loop. */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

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

  test("while interrupted, resume() calls context.resume() inside the click (Safari #394)", async () => {
    const fake = fakeContext();
    fake.setState("interrupted");
    const audio = webAudio(() => fake.context);
    const done = audio.resume();
    // The unlock sample starts, then resume must ask the browser while still interrupted: Safari
    // keeps that call pending for the click. Waiting for statechange first loses the gesture.
    await flush();
    expect(fake.resumes.map((entry) => entry.at)).toEqual(["interrupted"]);
    // Interruption ends while the click's resume is still pending: keep that same call. A second
    // resume() after await would be outside the gesture and Safari would stay silent.
    fake.setState("suspended");
    await flush();
    expect(fake.resumes).toHaveLength(1);
    fake.setState("running");
    fake.resumes[0]?.resolve();
    await done;
    expect(audio.running()).toBe(true);
  });

  test("while interrupted, a rejected resume waits and tries again after the interruption", async () => {
    const fake = fakeContext();
    fake.setState("interrupted");
    const audio = webAudio(() => fake.context);
    const done = audio.resume();
    await flush();
    const first = fake.resumes[0];
    expect(first?.at).toBe("interrupted");
    first?.reject(new DOMException("Cannot resume an interrupted AudioContext.", "InvalidStateError"));
    // Still interrupted: wait for statechange, do not spin on immediate rejects.
    await flush();
    expect(fake.resumes).toHaveLength(1);
    fake.setState("suspended");
    await flush();
    const second = fake.resumes[1];
    expect(second?.at).toBe("suspended");
    fake.setState("running");
    second?.resolve();
    await done;
    expect(audio.running()).toBe(true);
  });

  test("concurrent resume() calls share one browser resume from the click", async () => {
    const fake = fakeContext();
    fake.setState("suspended");
    const audio = webAudio(() => fake.context);
    const first = audio.resume();
    const second = audio.resume();
    await flush();
    expect(fake.resumes).toHaveLength(1);
    fake.setState("running");
    fake.resumes[0]?.resolve();
    await Promise.all([first, second]);
    expect(audio.running()).toBe(true);
  });

  test("a later resume() starts a new browser resume after an out-of-gesture wait", async () => {
    const fake = fakeContext();
    fake.setState("suspended");
    const audio = webAudio(() => fake.context);
    // Drop / autoplay: resume without a gesture can hang.
    const hung = audio.resume();
    await flush();
    expect(fake.resumes).toHaveLength(1);
    // A later click must call context.resume() again inside that gesture.
    const clicked = audio.resume();
    await flush();
    expect(fake.resumes).toHaveLength(2);
    fake.setState("running");
    fake.resumes[1]?.resolve();
    await clicked;
    expect(audio.running()).toBe(true);
    // The hung wait is abandoned for playback; leave it unsettled.
    void hung;
  });
});
