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

function fakeContext(now = 16.001451247165534, sampleRate = 44_100) {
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
    sampleRate,
    baseLatency: 0.01,
    outputLatency: 0.04,
    /** The output timestamp of the fake: null until the test sets it. */
    stamp: null as AudioTimestamp | null,
    getOutputTimestamp(): AudioTimestamp {
      return this.stamp ?? { contextTime: 0, performanceTime: 0 };
    },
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
    const audio = webAudio(
      () => fake.context,
      () => 0,
    );
    const sound = audio.sound(new Float32Array(24_000), 24_000);
    // A time on a sample frame: the voice starts there.
    const when = (Math.round(fake.context.currentTime * 44_100) + 4410) / 44_100;
    sound.start(when, 0.25, 0.01);

    // gains[0] is the master gain; gains[1] is the voice's gain.
    const voice = fake.gains[1];
    expect(voice).toBeDefined();
    expect(voice?.gain.value).toBe(0);
    expect(voice?.gain.events).toEqual([
      { kind: "set", value: 0, at: when },
      { kind: "ramp", value: 1, at: when + 0.01 },
    ]);
    expect(fake.sources[0]?.started?.when).toBe(when);
    expect(fake.sources[0]?.started?.offset).toBeCloseTo(0.25, 12);
  });

  test("the context plays at the rate of the mix with the playback latency, or at its own rate", () => {
    const asked: AudioContextOptions[] = [];
    const fake = fakeContext();
    webAudio(
      (options) => {
        asked.push(options);
        return fake.context;
      },
      () => 0,
    ).now();
    expect(asked).toEqual([{ latencyHint: "playback", sampleRate: 24_000 }]);
    const refused: AudioContextOptions[] = [];
    webAudio(
      (options) => {
        refused.push(options);
        if (options.sampleRate !== undefined) throw new DOMException("no such rate", "NotSupportedError");
        return fake.context;
      },
      () => 0,
    ).now();
    expect(refused).toEqual([{ latencyHint: "playback", sampleRate: 24_000 }, { latencyHint: "playback" }]);
  });

  test("a block that continues a voice starts at the sample frame where that voice stops, at full level", () => {
    const rate = 24_000;
    const fake = fakeContext(10, rate);
    const audio = webAudio(
      () => fake.context,
      () => 0,
    );
    const samples = new Float32Array(rate * 4);
    // The first sample of the chapter is between two frames.
    const at = 10.2 + 0.3 / rate;
    audio.sound(samples, rate).start(at, 0, 0.01);
    // The same audio from sample 30 000 (1.25 s) on.
    const cut = at + 30_000 / rate;
    audio.sound(samples, rate).start(cut, cut - at, 0);
    const [first, next] = fake.sources;
    first?.stop(cut);
    const frame = (time: number | undefined): number => (time ?? NaN) * rate;
    expect(frame(first?.started?.when)).toBeCloseTo(Math.round(at * rate), 6);
    expect(frame(next?.started?.when)).toBeCloseTo(Math.round(at * rate) + 30_000, 6);
    expect((next?.started?.offset ?? NaN) * rate).toBeCloseTo(30_000, 6);
    // No rise: the block is at full level from its first sample.
    expect(fake.gains[2]?.gain.events).toEqual([]);
    expect(fake.gains[2]?.gain.value).toBe(1);
  });

  test("a voice stopped with no fall stops at the sample frame of the cut, with no ramp", () => {
    const rate = 24_000;
    const fake = fakeContext(10, rate);
    const audio = webAudio(
      () => fake.context,
      () => 0,
    );
    const at = 10.2 + 0.3 / rate;
    const voice = audio.sound(new Float32Array(rate * 4), rate).start(at, 0, 0.01);
    const cut = at + 30_000 / rate;
    voice.stop(cut, 0);
    expect((fake.sources[0]?.stopped ?? NaN) * rate).toBeCloseTo(Math.round(at * rate) + 30_000, 6);
    expect(fake.gains[1]?.gain.events).toEqual([
      { kind: "set", value: 0, at: Math.round(at * rate) / rate },
      { kind: "ramp", value: 1, at: Math.round(at * rate) / rate + 0.01 },
    ]);
  });

  test("a pause before the cut of a block: the voice falls at the pause and stops at its cut, and the next block falls on the same curve", () => {
    const rate = 24_000;
    const fake = fakeContext(10, rate);
    const audio = webAudio(
      () => fake.context,
      () => 0,
    );
    const voice = audio.sound(new Float32Array(rate * 4), rate).start(10.2, 0, 0.01);
    voice.stop(12, 0);
    voice.stop(11, 0.01);
    expect(fake.sources[0]?.stopped).toBeCloseTo(11.01, 9);
    expect(fake.gains[1]?.gain.events.slice(2)).toEqual([
      { kind: "set", value: 1, at: 11 },
      { kind: "ramp", value: 0, at: 11.01 },
    ]);
    // A cut inside the fall: the voice falls and stops at the cut. The next block (no rise)
    // continues the same fall from the same time, so the two blocks are one fall.
    const samples = new Float32Array(rate * 4);
    const near = audio.sound(samples, rate).start(10.2, 0, 0.01);
    near.stop(11.005, 0);
    const next = audio.sound(samples, rate).start(11.005, 11.005 - 10.2, 0);
    near.stop(11, 0.01);
    next.stop(11, 0.01);
    expect(fake.sources[1]?.stopped).toBeCloseTo(11.005, 9);
    expect(fake.gains[2]?.gain.events.slice(2)).toEqual([
      { kind: "set", value: 1, at: 11 },
      { kind: "ramp", value: 0, at: 11.01 },
    ]);
    expect(fake.sources[2]?.stopped).toBeCloseTo(11.01, 9);
    expect(fake.gains[3]?.gain.events).toEqual([
      { kind: "set", value: 1, at: 11 },
      { kind: "ramp", value: 0, at: 11.01 },
    ]);
    // A fall that ends before the next block starts: the next block plays nothing.
    const far = audio.sound(samples, rate).start(11.5, 11.5 - 10.2, 0);
    far.stop(11, 0.01);
    expect(fake.sources[3]?.stopped).toBe(11);
    expect(fake.gains[4]?.gain.events).toEqual([]);
    // A stop after the cut changes nothing.
    const other = audio.sound(samples, rate).start(10.2, 0, 0.01);
    other.stop(11, 0);
    other.stop(11.5, 0.01);
    expect(fake.sources[4]?.stopped).toBe(11);
  });

  test("a voice whose start is less than one step of the clock away can already play: a stop makes it fall", () => {
    const rate = 24_000;
    // One step of Firefox's clock: 256 frames.
    const step = 256 / rate;
    const stopOf = (learn: boolean): { stopped: number | null; events: GainEvent[] | undefined } => {
      const fake = fakeContext(10, rate);
      let page = 0;
      const audio = webAudio(
        () => fake.context,
        () => page,
      );
      audio.now();
      if (learn) {
        // The clock moves one step in 1 ms of the page's clock.
        page += 1;
        Object.assign(fake.context, { currentTime: 10 + step });
        audio.now();
      }
      const when = 10.2;
      const voice = audio.sound(new Float32Array(rate * 4), rate).start(when, 0, 0.01);
      // The clock is 20 ms before the start: more than the smallest margin, less than three steps.
      page += 200;
      Object.assign(fake.context, { currentTime: when - 0.02 });
      audio.now();
      voice.stop(when - 0.02, 0.01);
      return { stopped: fake.sources[0]?.stopped ?? null, events: fake.gains[1]?.gain.events.slice(2) };
    };
    // The clock moves in steps: the audio thread can already play the voice. It falls after its rise.
    const played = stopOf(true);
    expect(played.stopped).toBeCloseTo(10.22, 9);
    expect(played.events?.map((event) => event.kind)).toEqual(["set", "ramp"]);
    expect(played.events?.[0]?.at).toBeCloseTo(10.21, 9);
    expect(played.events?.[1]).toMatchObject({ kind: "ramp", value: 0 });
    expect(played.events?.[1]?.at).toBeCloseTo(10.22, 9);
    expect(stopOf(false)).toEqual({ stopped: 10.18, events: [] });
  });

  test("the heard time is the audio time at the speaker: from the output timestamp, never back", () => {
    // No timestamp yet: the clock less the latency of the output.
    expect(
      webAudio(
        () => fakeContext(10, 24_000).context,
        () => 0,
      ).heard(),
    ).toBeCloseTo(10 - 0.04 - 0.01, 9);
    const fake = fakeContext(10, 24_000);
    let page = 5_000;
    const audio = webAudio(
      () => fake.context,
      () => page,
    );
    // The speaker played audio time 9.9 at page time 4 980 ms: now, 20 ms later, it plays 9.92.
    Object.assign(fake.context, { stamp: { contextTime: 9.9, performanceTime: 4_980 } });
    expect(audio.heard()).toBeCloseTo(9.92, 9);
    // A timestamp that lags a little does not move the time back.
    Object.assign(fake.context, { stamp: { contextTime: 9.89, performanceTime: 4_980 } });
    expect(audio.heard()).toBeCloseTo(9.92, 9);
    // A clock that stopped: the heard time does not run after it.
    page = 9_000;
    expect(audio.heard()).toBe(10);
  });

  test("while interrupted, resume() calls context.resume() inside the click (Safari #394)", async () => {
    const fake = fakeContext();
    fake.setState("interrupted");
    const audio = webAudio(
      () => fake.context,
      () => 0,
    );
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
    const audio = webAudio(
      () => fake.context,
      () => 0,
    );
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
    const audio = webAudio(
      () => fake.context,
      () => 0,
    );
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
    const audio = webAudio(
      () => fake.context,
      () => 0,
    );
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
