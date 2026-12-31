import { describe, expect, test } from "vitest";

import { soundOutput } from "../src/sound-output.ts";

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
  buffer: { duration: number; copyToChannel(source: Float32Array, channel: number): void } | null | undefined;
  started: { when: number; offset: number } | null | undefined;
  stopped: number | null | undefined;
  connect<T>(destination: T): T;
  start(when?: number | null | undefined, offset?: number | null | undefined): void;
  stop(when?: number | null | undefined): void;
}

function fakeContext(now: number, sampleRate: number, worklet: boolean) {
  const gains: FakeGain[] = [];
  /** The modules that the page loads, and the end of each load. */
  const modules: { url: string; loaded: () => void; failed: (error: Error) => void }[] = [];
  let closed = 0;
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
    stamp: null as AudioTimestamp | null | undefined,
    getOutputTimestamp(): AudioTimestamp {
      return this.stamp ?? { contextTime: 0, performanceTime: 0 };
    },
    destination: {},
    audioWorklet: worklet
      ? {
          addModule: (url: string): Promise<void> =>
            new Promise((resolve, reject) => {
              modules.push({ url, loaded: resolve, failed: reject });
            }),
        }
      : undefined,
    addEventListener: (
      type: string,
      listener: () => void,
      options?: { once?: boolean | null | undefined } | null | undefined,
    ) => {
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
    close: (): Promise<void> => {
      closed++;
      return closed === 1 ? Promise.resolve() : Promise.reject(new Error("a closed context"));
    },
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
        start: (when: number | null | undefined, offset: number | null | undefined) => {
          source.started = { when: when ?? 0, offset: offset ?? 0 };
        },
        stop: (when: number) => {
          source.stopped = when;
        },
      };
      sources.push(source);
      return source;
    },
  };
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake of the AudioContext subset that soundOutput uses
    context: context as unknown as AudioContext,
    gains,
    sources,
    modules,
    closed: () => closed,
    resumes,
    /** The browser changes the state. With `quiet`, it sends no `statechange` (WebKit, #862). */
    setState: (next: string, quiet: boolean) => {
      state = next;
      if (quiet) return;
      // A copy: a `once` listener removes itself while this loop runs.
      for (const listener of Array.from(listeners)) listener();
    },
  };
}

/** A fake audio worklet node: the messages that it gets, and where it connects. */
interface FakeNode {
  name: string;
  options: AudioWorkletNodeOptions;
  posted: { message: unknown; transfer: Transferable[] }[];
  connected: unknown[];
  port: {
    listeners: ((event: MessageEvent) => void)[];
    addEventListener(type: string, listener: (event: MessageEvent) => void): void;
    start(): void;
    postMessage(message: unknown, transfer: Transferable[]): void;
  };
}

/** The URL of the script of the worklet. */
const SCRIPT = "/assets/sound-worklet.js";

/** The sound output on a fake browser with `context`: what it asked each audio context for, and its nodes. */
function outputOn(context: AudioContext, userAgent: string, next?: AudioContext | null | undefined) {
  const asked: (AudioContextOptions | null | undefined)[] = [];
  const nodes: FakeNode[] = [];
  const browser = {
    navigator: { userAgent },
    AudioContext: function (options?: AudioContextOptions | null | undefined): AudioContext {
      asked.push(options);
      return asked.length > 1 && next != null ? next : context;
    },
    AudioWorkletNode: function (_context: BaseAudioContext, name: string, options: AudioWorkletNodeOptions) {
      const node: FakeNode = {
        name,
        options,
        posted: [],
        connected: [],
        port: {
          listeners: [],
          addEventListener: (_type, listener) => {
            node.port.listeners.push(listener);
          },
          start: () => undefined,
          postMessage: (message, transfer) => {
            node.posted.push({ message, transfer });
          },
        },
      };
      nodes.push(node);
      return {
        port: node.port,
        connect: (destination: unknown) => {
          node.connected.push(destination);
          return destination;
        },
      };
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake of the browser subset that soundOutput uses
  const audio = soundOutput(browser as unknown as Parameters<typeof soundOutput>[0], SCRIPT);
  return { audio, asked, nodes };
}

/** Flushes microtasks from `await` of resume's state loop. */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

const CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const firefox = (version: number): string =>
  `Mozilla/5.0 (X11; Linux x86_64; rv:${String(version)}.0) Gecko/20100101 Firefox/${String(version)}.0`;

/** The heard time in the browser `userAgent`, and what the page asked it for. */
const heardIn = (userAgent: string): { heard: number; asked: string[] } => {
  const asked: string[] = [];
  const { context } = fakeContext(10, 24_000, true);
  Object.defineProperty(context, "outputLatency", {
    get: () => {
      asked.push("outputLatency");
      return 0.04;
    },
  });
  Object.assign(context, {
    getOutputTimestamp: () => {
      asked.push("getOutputTimestamp");
      return { contextTime: 0, performanceTime: 0 };
    },
  });
  const { audio } = outputOn(context, userAgent);
  return { heard: audio.heard(0), asked };
};

describe("soundOutput", () => {
  test("the messages to the worklet wait for its module, then go to its node in order, with their buffers", async () => {
    const fake = fakeContext(16.001451247165534, 44_100, true);
    const { audio, nodes } = outputOn(fake.context, CHROME);
    const heard: unknown[] = [];
    audio.listen((message) => heard.push(message));
    const samples = new Float32Array(4);
    const piece = { index: 0, start: 0, samples };
    audio.send({ kind: "audio", generation: 1, rate: 24_000, pieces: [piece], drop: [], limit: 4 });
    audio.send({ kind: "play", id: 1, at: 0, limit: 4 });
    expect(fake.modules.map((m) => m.url)).toEqual([SCRIPT]);
    expect(nodes).toEqual([]);
    fake.modules[0]?.loaded();
    await flush();
    const [node] = nodes;
    expect(node?.name).toBe("aula-sound");
    expect(node?.options).toEqual({ numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
    // The node plays into the gain of the volume.
    expect(node?.connected).toEqual([fake.gains[0]]);
    expect(node?.posted.map((p) => p.message)).toMatchObject([{ kind: "audio" }, { kind: "play" }]);
    expect(node?.posted.map((p) => p.transfer)).toEqual([[samples.buffer], []]);
    // After the load, a message goes at once; the messages of the worklet go to the listener.
    audio.send({ kind: "pause", id: 2 });
    expect(node?.posted).toHaveLength(3);
    const segment = { kind: "segment", id: 1, generation: 1, time: 0, at: 0, moving: true };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the listener reads only `data`
    for (const listener of node?.port.listeners ?? []) listener({ data: segment } as MessageEvent);
    expect(heard).toEqual([segment]);
  });

  test("a script of the worklet that did not load: the next click loads it in a new context, and a close closes one time", async () => {
    const fake = fakeContext(0, 44_100, true);
    const next = fakeContext(0, 44_100, true);
    const { audio, nodes } = outputOn(fake.context, CHROME, next.context);
    const lost = audio.loaded();
    fake.modules[0]?.failed(new Error("offline"));
    await expect(lost).rejects.toThrow(`${SCRIPT} did not load`);
    await audio.resume();
    expect(fake.closed()).toBe(1);
    next.modules[0]?.loaded();
    await audio.loaded();
    expect(nodes).toHaveLength(1);
    await Promise.all([audio.close(), audio.close()]);
    await audio.close();
    expect(next.closed()).toBe(1);
  });

  test("a page with no audio worklet (not secure): an error that says so", () => {
    const fake = fakeContext(16, 44_100, false);
    const { audio } = outputOn(fake.context, CHROME);
    expect(() => audio.now()).toThrow("The sound needs a secure page");
  });

  test("the context plays at the rate of the device with the playback latency, and gives that rate when it is made", () => {
    const { audio, asked } = outputOn(fakeContext(0, 44_100, true).context, CHROME);
    const rates: number[] = [];
    audio.made((rate) => rates.push(rate));
    // No context before its first use.
    expect(asked).toEqual([]);
    expect(audio.rate()).toBe(44_100);
    expect(asked).toEqual([{ latencyHint: "playback" }]);
    audio.made((rate) => rates.push(-rate));
    expect(rates).toEqual([44_100, -44_100]);
  });

  test("the heard time is the audio time at the speaker: from the output timestamp, never back", () => {
    // No timestamp yet: the clock less the latency of the output.
    expect(outputOn(fakeContext(10, 24_000, true).context, CHROME).audio.heard(0)).toBeCloseTo(10 - 0.04 - 0.01, 9);
    const fake = fakeContext(10, 24_000, true);
    const { audio } = outputOn(fake.context, CHROME);
    // The speaker played audio time 9.9 at page time 4 980 ms: 20 ms later, it plays 9.92.
    Object.assign(fake.context, { stamp: { contextTime: 9.9, performanceTime: 4_980 } });
    expect(audio.heard(5_000)).toBeCloseTo(9.92, 9);
    // A timestamp that lags a little does not move the time back.
    Object.assign(fake.context, { stamp: { contextTime: 9.89, performanceTime: 4_980 } });
    expect(audio.heard(5_000)).toBeCloseTo(9.92, 9);
    // A clock that stopped: the heard time does not run after it.
    expect(audio.heard(9_000)).toBe(10);
  });

  test("the heard time moves as evenly as the animation frames, also when each timestamp has an error, and goes to a new latency", () => {
    const fake = fakeContext(10, 44_100, true);
    const { audio } = outputOn(fake.context, CHROME);
    const interval = 1000 / 180;
    /** Plays `seconds` with `latency`, and gives the times that the page heard: each timestamp is up to 3 ms wrong. */
    const play = (from: number, seconds: number, latency: number): number[] =>
      Array.from({ length: Math.round(seconds * 180) }, (_, k) => {
        const page = from + k * interval;
        const error = 0.003 * Math.sin(k * 2.4);
        const stamp = { contextTime: page / 1000 - latency + error, performanceTime: page };
        Object.assign(fake.context, { stamp, currentTime: page / 1000 });
        return audio.heard(page);
      });
    const steps = (times: number[]): number[] =>
      times.slice(1).map((time, k) => ((time - (times[k] ?? 0)) * 1000) / interval);
    // The steps differ from the refresh of the screen by 2% or less; those of the timestamps differ by 100%.
    const first = play(10_000, 3, 0.05);
    for (const step of steps(first)) expect(Math.abs(step - 1)).toBeLessThan(0.02);
    expect(first.at(-1)).toBeCloseTo(13 - interval / 1000 - 0.05, 2);
    // The sound has another output: the picture goes to it with no jump.
    const second = play(13_000, 5, 0.09);
    for (const step of steps(second)) expect(Math.abs(step - 1)).toBeLessThan(0.055);
    expect(second.at(-1)).toBeCloseTo(18 - interval / 1000 - 0.09, 2);
  });

  test("Firefox before 164 can stop for ever when a page asks for the output latency: the page does not ask it", () => {
    expect(heardIn(firefox(163))).toEqual({ heard: 10 - 0.01, asked: [] });
    expect(heardIn(firefox(164))).toEqual({ heard: 10 - 0.04 - 0.01, asked: ["getOutputTimestamp", "outputLatency"] });
  });

  test("concurrent resume() calls share one browser resume from the click", async () => {
    const fake = fakeContext(16.001451247165534, 44_100, true);
    fake.setState("suspended", false);
    const { audio } = outputOn(fake.context, CHROME);
    const first = audio.resume();
    const second = audio.resume();
    await flush();
    expect(fake.resumes).toHaveLength(1);
    fake.setState("running", false);
    fake.resumes[0]?.resolve();
    await Promise.all([first, second]);
    expect(audio.running()).toBe(true);
  });

  test("a later resume() starts a new browser resume after an out-of-gesture wait", async () => {
    const fake = fakeContext(16.001451247165534, 44_100, true);
    fake.setState("suspended", false);
    const { audio } = outputOn(fake.context, CHROME);
    // Drop / autoplay: resume without a gesture can hang.
    const hung = audio.resume();
    await flush();
    expect(fake.resumes).toHaveLength(1);
    // A later click must call context.resume() again inside that gesture.
    const clicked = audio.resume();
    await flush();
    expect(fake.resumes).toHaveLength(2);
    fake.setState("running", false);
    fake.resumes[1]?.resolve();
    await clicked;
    expect(audio.running()).toBe(true);
    // The hung wait is abandoned for playback; leave it unsettled.
    void hung;
  });
});
