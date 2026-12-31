import { settled } from "aula-contract/either";
import { expect, test } from "vitest";

import { pageVoice } from "../src/page-voice.ts";
import type { SoundOutput } from "../src/sound-output.ts";
import type { FromOutput, ToOutput } from "../src/sound-worklet.ts";
import type { FromAnyWorker } from "../src/page-worker.ts";
import type { FromTextVoice, ToTextVoice } from "../src/text-voice-worker.ts";

// The page's side of a voice that speaks a text, on a fake worker and a fake output. The real ones speak in the browser test
// (packages/web-tests/tests/voice.spec.ts).

/** Lets the promises that can go on do so. */
const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** A voice whose worker and output do what the test says. */
async function fakeVoice() {
  const asked: ToTextVoice[] = [];
  const sent: ToOutput[] = [];
  /** What gives the page a message of each worker, in the order of their start. */
  const workers: ((message: FromTextVoice | FromAnyWorker) => void)[] = [];
  const ended = new Set<number>();
  let closed = 0;
  const answer = (message: FromTextVoice | FromAnyWorker, worker: number): void => workers[worker]?.(message);
  let hear: (message: FromOutput) => void = () => undefined;
  let changed: () => void = () => undefined;
  let running = true;
  let time = 0;
  const resumes: PromiseWithResolvers<void>[] = [];
  const unused = (): never => {
    throw new Error("the voice does not use it");
  };
  const output: SoundOutput = {
    resume: () => {
      if (running) return Promise.resolve();
      const resume = Promise.withResolvers<void>();
      resumes.push(resume);
      return resume.promise;
    },
    loaded: () => Promise.resolve(),
    close: () => {
      closed++;
      return Promise.resolve();
    },
    rate: () => 48_000,
    send: (message) => sent.push(message),
    listen: (listener) => {
      hear = listener;
    },
    changed: (listener) => {
      changed = listener;
    },
    check: () => undefined,
    now: () => time,
    heard: unused,
    running: () => running,
    volume: unused,
    made: unused,
  };
  const opened = pageVoice(
    {
      start: () => {
        const worker = workers.length;
        workers.push(() => undefined);
        return {
          postMessage: (message) => asked.push(message),
          addEventListener: (type: string, listener: (event: never) => void) => {
            if (type === "message")
              workers[worker] = (data) => {
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the listener reads only `data`
                listener({ data } as never);
              };
          },
          terminate: () => ended.add(worker),
        };
      },
      script: "https://host.example/voice-worker.js",
      module: { url: "https://host.example/voice.wasm", threads: null },
      output,
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the test reads only the length
      buffer: (samples) => ({ length: samples.length }) as AudioBuffer,
      wait: flush,
    },
    { language: "en" },
  );
  answer({ kind: "listens" }, 0);
  await flush();
  answer({ kind: "ready" }, 0);
  return {
    voice: await opened,
    /** The sentences that the page asked for: the number of its text, and its place there. */
    asked,
    sentences: () => asked.flatMap((one) => (one.kind === "speak" ? [[one.id, one.sentence]] : [])),
    sent,
    ended: () => [ended.size, closed],
    /** The worker speaks the next sentence, `samples` samples of a text of `sentences` sentences. */
    speech: async (samples: number, sentences: number) => {
      answer({ kind: "sentence", sound: { samples: new Float32Array(samples), sentences } }, 0);
      await flush();
    },
    /** The worker with the number `worker`, 0 for the one that speaks, gives the page `message`. */
    answer: async (message: FromTextVoice | FromAnyWorker, worker: number) => {
      answer(message, worker);
      await flush();
    },
    /** The system stops the clock of the output, or it runs again. */
    clock: (runs: boolean) => {
      running = runs;
      changed();
    },
    resumes,
    /** The sound of the last play command moves, and comes to the audio time `seconds`. */
    plays: async (seconds: number) => {
      const id = sent.findLast((message) => message.kind === "play")?.id ?? 0;
      hear({ kind: "segment", id, generation: id, time: 0, at: 0, moving: true });
      time = seconds;
      await flush();
      await flush();
    },
    /** The sound of the last play command comes to the sample `at`, where the output has no more. */
    stalled: (at: number) => {
      const id = sent.findLast((message) => message.kind === "play")?.id ?? 0;
      hear({ kind: "stalled", id, generation: id, at });
    },
  };
}

test("a text plays after its first sentence, and ends with the sound of its last one", async () => {
  const fake = await fakeVoice();
  let ended = false;
  const spoken = fake.voice.speak("One. Two.").then(() => {
    ended = true;
  });
  await fake.speech(100, 2);
  expect(fake.sent.map(({ kind }) => kind)).toEqual(["audio", "play"]);
  expect(fake.sent[1]).toMatchObject({ at: 0, limit: 100 });
  // The sound waits for the second sentence.
  fake.stalled(100);
  await fake.speech(50, 2);
  expect(fake.sent[2]).toMatchObject({ kind: "audio", limit: 150, pieces: [{ index: 1, start: 100 }] });
  expect([ended, fake.sentences()]).toEqual([
    false,
    [
      [1, 0],
      [1, 1],
    ],
  ]);
  fake.stalled(150);
  await spoken;
});

test("a new text and a stop end the one before, and the voice makes no more of its sentences", async () => {
  const fake = await fakeVoice();
  const first = fake.voice.speak("One. Two. Three.");
  await fake.speech(100, 3);
  const second = fake.voice.speak("Four. Five.");
  await first;
  expect(fake.sent.at(-1)?.kind).toBe("pause");
  // The sentence that the worker made for the first text does not play.
  await fake.speech(100, 3);
  expect(fake.sent.at(-1)?.kind).toBe("pause");
  await fake.speech(70, 2);
  expect(fake.sent.at(-1)).toMatchObject({ kind: "play", limit: 70 });
  fake.voice.stop();
  await second;
  await fake.speech(70, 2);
  expect(fake.sent.at(-1)?.kind).toBe("pause");
  expect(fake.sentences()).toEqual([
    [1, 0],
    [1, 1],
    [2, 0],
    [2, 1],
  ]);
});

test("an error of a text goes to its call, and the voice speaks the next text", async () => {
  const fake = await fakeVoice();
  const refused = settled(fake.voice.audio(""));
  await fake.answer({ kind: "refused", message: "error: the text has no words" }, 0);
  expect(await refused).toMatchObject({ left: { message: "error: the text has no words" } });
  const sound = fake.voice.audio("One. Two.");
  await fake.speech(100, 2);
  await fake.speech(50, 2);
  expect((await sound).length).toBe(150);
  expect(fake.sent).toEqual([]);
});

test("a closed voice frees its worker and its output, and each call says why it does not speak", async () => {
  const fake = await fakeVoice();
  const spoken = fake.voice.speak("One. Two.");
  const sound = settled(fake.voice.audio("Three."));
  fake.voice.close();
  await spoken;
  expect(await sound).toMatchObject({ _tag: "Left" });
  expect(fake.ended()).toEqual([1, 1]);
  await expect(fake.voice.speak("Four.")).rejects.toThrow("the voice is closed: load it again with loadVoice");
});

test("the page starts a worker for each thread of the voice, and an error of one of them stops the voice", async () => {
  const fake = await fakeVoice();
  const memory = new WebAssembly.Memory({ initial: 1 });
  const module = new WebAssembly.Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0));
  const thread = { kind: "thread", thread: { module, memory, id: 1, work: 8 } } as const;
  await fake.answer(thread, 0);
  await fake.answer({ kind: "listens" }, 1);
  expect(fake.asked.at(-1)).toBe(thread);
  const sound = settled(fake.voice.audio("One."));
  await fake.answer({ kind: "crash", crash: { message: "unreachable", place: null, stack: [] } }, 1);
  expect(await sound).toMatchObject({ left: { message: "unreachable" } });
  expect(fake.ended()[0]).toBe(2);
  await expect(fake.voice.speak("Two.")).rejects.toThrow("unreachable");
});

test("a clock that the system stops starts again, and one that does not is the error of the text", async () => {
  const fake = await fakeVoice();
  const spoken = settled(fake.voice.speak("One."));
  await fake.speech(100, 1);
  fake.clock(false);
  expect(fake.resumes).toHaveLength(1);
  fake.resumes[0]?.resolve();
  fake.clock(true);
  expect(fake.resumes).toHaveLength(1);
  fake.clock(false);
  fake.resumes[1]?.reject(new Error("no device"));
  expect(await spoken).toMatchObject({ left: { message: "no device" } });
  expect(fake.sent.at(-1)?.kind).toBe("pause");
  // No text plays: the clock can stop.
  fake.clock(false);
  expect(fake.resumes).toHaveLength(2);
});

test("a long text has some seconds of speech ready, and the output drops the sentences that played", async () => {
  const fake = await fakeVoice();
  const spoken = fake.voice.speak("One. Two. Three. Four.");
  await fake.speech(12 * 48_000, 4);
  await fake.speech(12 * 48_000, 4);
  expect(fake.sentences()).toHaveLength(2);
  await fake.plays(13);
  expect(fake.sentences()).toHaveLength(3);
  await fake.speech(12 * 48_000, 4);
  expect(fake.sent.at(-1)).toMatchObject({ kind: "audio", drop: [0], pieces: [{ index: 2 }] });
  fake.voice.stop();
  await spoken;
});
