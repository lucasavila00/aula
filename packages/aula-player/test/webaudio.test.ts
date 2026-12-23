import { describe, expect, test } from "vitest";

import { webAudio } from "../src/webaudio.ts";
import { PROCESSOR } from "../src/worklet.ts";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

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
  const modules: { url: string; loaded: () => void }[] = [];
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
            new Promise((resolve) => {
              modules.push({ url, loaded: resolve });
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
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake of the AudioContext subset that webAudio uses
    context: context as unknown as AudioContext,
    gains,
    sources,
    modules,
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

/** The worklet of `webAudio`: a fake node for each node that it makes. */
function fakeWorklet() {
  const nodes: FakeNode[] = [];
  return {
    nodes,
    worklet: {
      url: "/assets/player-worklet.js",
      node: (_context: AudioContext, name: string, options: AudioWorkletNodeOptions): AudioWorkletNode => {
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
        const audioNode = {
          port: node.port,
          connect: (destination: unknown) => {
            node.connected.push(destination);
            return destination;
          },
        };
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake of the AudioWorkletNode subset that webAudio uses
        return audioNode as unknown as AudioWorkletNode;
      },
    },
  };
}

/** Flushes microtasks from `await` of resume's state loop. */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

const CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const firefox = (version: number): string =>
  `Mozilla/5.0 (X11; Linux x86_64; rv:${String(version)}.0) Gecko/20100101 Firefox/${String(version)}.0`;

describe("webAudio", () => {
  test("the messages to the worklet wait for its module, then go to its node in order, with their buffers", async () => {
    await using _run = await videoRun(await pageEngine());
    const fake = fakeContext(16.001451247165534, 44_100, true);
    const { nodes, worklet } = fakeWorklet();
    const audio = webAudio(
      () => fake.context,
      () => 0,
      worklet,
      CHROME,
    );
    const heard: unknown[] = [];
    audio.listen((message) => heard.push(message));
    const samples = new Float32Array(4);
    audio.send(
      { kind: "audio", generation: 1, rate: 24_000, speed: 1, shift: 0, chapters: [], drop: [], limit: 2 },
      [],
    );
    audio.send({ kind: "play", id: 1, at: 0, limit: 2 }, [samples.buffer]);
    expect(fake.modules.map((m) => m.url)).toEqual(["/assets/player-worklet.js"]);
    expect(nodes).toEqual([]);
    fake.modules[0]?.loaded();
    await flush();
    const [node] = nodes;
    expect(node?.name).toBe(PROCESSOR);
    expect(node?.options).toEqual({ numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
    // The node plays into the gain of the volume.
    expect(node?.connected).toEqual([fake.gains[0]]);
    expect(node?.posted.map((p) => p.message)).toMatchObject([{ kind: "audio" }, { kind: "play" }]);
    expect(node?.posted[1]?.transfer).toEqual([samples.buffer]);
    // After the load, a message goes at once; the messages of the worklet go to the listener.
    audio.send({ kind: "pause", id: 2 }, []);
    expect(node?.posted).toHaveLength(3);
    const segment = { kind: "segment", id: 1, generation: 1, time: 0, at: 0, moving: true, speed: 1 };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the listener reads only `data`
    for (const listener of node?.port.listeners ?? []) listener({ data: segment } as MessageEvent);
    expect(heard).toEqual([segment]);
  });

  test("a page with no audio worklet (not secure): an error that says so", async () => {
    await using _run = await videoRun(await pageEngine());
    const fake = fakeContext(16, 44_100, false);
    const audio = webAudio(
      () => fake.context,
      () => 0,
      fakeWorklet().worklet,
      CHROME,
    );
    expect(() => audio.now()).toThrow("The sound needs a secure page");
  });

  test("the context plays at the rate of the device with the playback latency, and gives that rate when it is made", async () => {
    await using _run = await videoRun(await pageEngine());
    const asked: AudioContextOptions[] = [];
    const fake = fakeContext(0, 44_100, true);
    const audio = webAudio(
      (options) => {
        asked.push(options);
        return fake.context;
      },
      () => 0,
      fakeWorklet().worklet,
      CHROME,
    );
    const rates: number[] = [];
    audio.made((rate) => rates.push(rate));
    // No context before its first use.
    expect(asked).toEqual([]);
    expect(audio.rate()).toBe(44_100);
    expect(asked).toEqual([{ latencyHint: "playback" }]);
    audio.made((rate) => rates.push(-rate));
    expect(rates).toEqual([44_100, -44_100]);
  });

  test("the heard time is the audio time at the speaker: from the output timestamp, never back", async () => {
    await using _run = await videoRun(await pageEngine());
    // No timestamp yet: the clock less the latency of the output.
    expect(
      webAudio(
        () => fakeContext(10, 24_000, true).context,
        () => 0,
        fakeWorklet().worklet,
        CHROME,
      ).heard(),
    ).toBeCloseTo(10 - 0.04 - 0.01, 9);
    const fake = fakeContext(10, 24_000, true);
    let page = 5_000;
    const audio = webAudio(
      () => fake.context,
      () => page,
      fakeWorklet().worklet,
      CHROME,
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

  test("Firefox before 164 can stop for ever when a page asks for the output latency: the page does not ask it", async () => {
    await using _run = await videoRun(await pageEngine());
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
      const audio = webAudio(
        () => context,
        () => 0,
        fakeWorklet().worklet,
        userAgent,
      );
      return { heard: audio.heard(), asked };
    };
    expect(heardIn(firefox(163))).toEqual({ heard: 10 - 0.01, asked: [] });
    expect(heardIn(firefox(164))).toEqual({ heard: 10 - 0.04 - 0.01, asked: ["getOutputTimestamp", "outputLatency"] });
  });

  test("concurrent resume() calls share one browser resume from the click", async () => {
    await using _run = await videoRun(await pageEngine());
    const fake = fakeContext(16.001451247165534, 44_100, true);
    fake.setState("suspended", false);
    const audio = webAudio(
      () => fake.context,
      () => 0,
      fakeWorklet().worklet,
      CHROME,
    );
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
    await using _run = await videoRun(await pageEngine());
    const fake = fakeContext(16.001451247165534, 44_100, true);
    fake.setState("suspended", false);
    const audio = webAudio(
      () => fake.context,
      () => 0,
      fakeWorklet().worklet,
      CHROME,
    );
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
