import { describe, expect, test } from "vitest";

import type { Narrator } from "./narrator.ts";
import {
  downloadProgress,
  downloadStep,
  SLOW_SPEECH,
  SLOW_STEP,
  SLOW_SUFFIX,
  startStep,
  stepSentence,
  type StepTimer,
  watchSteps,
} from "./steps.ts";

/** A function that does nothing. */
const quiet = (): void => undefined;

/** A response whose body gives chunks of `chunks` bytes. */
const body = (chunks: number[]): Response =>
  new Response(
    new ReadableStream<Uint8Array>({
      start: (controller) => {
        for (const size of chunks) controller.enqueue(new Uint8Array(size));
        controller.close();
      },
    }),
  );

/** A timer that runs only when the test says that `ms` milliseconds passed. */
function manualTimer() {
  const waiting = new Set<{ at: number; run: () => void }>();
  let now = 0;
  const timer: StepTimer = {
    after: (ms, run) => {
      const entry = { at: now + ms, run };
      waiting.add(entry);
      return () => {
        waiting.delete(entry);
      };
    },
  };
  return {
    timer,
    pass: (ms: number): void => {
      now += ms;
      for (const entry of waiting) {
        if (entry.at > now) continue;
        waiting.delete(entry);
        entry.run();
      }
    },
  };
}

/** A narrator whose speech waits until the test releases it. */
function slowNarrator() {
  let status: (step: string) => void = quiet;
  let release: () => void = quiet;
  const narrator: Narrator = {
    id: "slow",
    speak: () =>
      new Promise((resolve) => {
        release = () => resolve({ samples: new Float32Array(1), sampleRate: 10, words: [] });
      }),
    time: () => Promise.resolve({ samples: 1, sampleRate: 10, words: [] }),
    onStatus: (changed) => {
      status = changed;
    },
  };
  return { narrator, step: (text: string) => status(text), release: () => release() };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

describe("the steps of a narrator", () => {
  test("the download and the start have numbers", () => {
    expect(downloadStep(12_400_000, 29_374_756)).toBe("downloading the narrator, 12 of 29 MB");
    expect(downloadStep(12_400_000, 0)).toBe("downloading the narrator, 12 MB");
    expect(startStep(1, 2, "the model")).toBe("starting the narrator, 1 of 2: the model");
    expect(stepSentence("starting the narrator, 1 of 2: the model")).toBe("Starting the narrator, 1 of 2: the model…");
  });

  test("several downloads are one step: the bytes of all the bodies, of all their totals", async () => {
    const steps: string[] = [];
    const progress = downloadProgress((step) => steps.push(step));
    const [a, b] = await Promise.all([
      progress.read(body([1_000_000, 1_000_000]), 2_000_000),
      progress.read(body([1_000_000]), 1_000_000),
    ]);
    expect([a.byteLength, b.byteLength]).toEqual([2_000_000, 1_000_000]);
    expect(steps[0]).toBe("downloading the narrator, 0 of 2 MB");
    expect(steps.at(-1)).toBe("downloading the narrator, 3 of 3 MB");
    // Each step is new.
    expect(new Set(steps).size).toBe(steps.length);
  });

  test("a known total of all the downloads is in the first step, before any response", async () => {
    const steps: string[] = [];
    const progress = downloadProgress((step) => steps.push(step), 3_000_000);
    expect(steps).toEqual(["downloading the narrator, 0 of 3 MB"]);
    await Promise.all([progress.read(body([1_000_000, 1_000_000]), 2_000_000), progress.read(body([1_000_000]))]);
    expect(steps.every((step) => step.endsWith(" of 3 MB"))).toBe(true);
    expect(steps.at(-1)).toBe("downloading the narrator, 3 of 3 MB");
  });

  test("a body with no known size counts its Content-Length, unless it is encoded", async () => {
    const steps: string[] = [];
    const progress = downloadProgress((step) => steps.push(step));
    await progress.read(new Response(new Uint8Array(2_000_000), { headers: { "Content-Length": "2000000" } }));
    expect(steps.at(-1)).toBe("downloading the narrator, 2 of 2 MB");
    const encoded = downloadProgress((step) => steps.push(step));
    await encoded.read(
      new Response(new Uint8Array(2_000_000), { headers: { "Content-Length": "500000", "Content-Encoding": "br" } }),
    );
    expect(steps.at(-1)).toBe("downloading the narrator, 2 MB");
  });

  test("a step that does not change for a while, and a slow speech, say that they take longer than usual", async () => {
    const { timer, pass } = manualTimer();
    const { narrator, step, release } = slowNarrator();
    const steps: string[] = [];
    const speak = watchSteps(narrator, timer, (text) => steps.push(text));
    step("downloading the narrator, 1 of 29 MB");
    pass(SLOW_STEP - 1);
    step("downloading the narrator, 2 of 29 MB");
    pass(SLOW_STEP - 1);
    expect(steps).toEqual(["downloading the narrator, 1 of 29 MB", "downloading the narrator, 2 of 29 MB"]);
    pass(1);
    expect(steps.at(-1)).toBe(`downloading the narrator, 2 of 29 MB${SLOW_SUFFIX}`);
    step("");
    const speech = speak("Hello.", 1);
    pass(SLOW_STEP);
    expect(steps.slice(-2)).toEqual(["", SLOW_SPEECH]);
    release();
    await speech;
    await settle();
    expect(steps.at(-1)).toBe("");
    // A speech after it: no step until it is slow.
    const quick = speak("Hi.", 1);
    pass(SLOW_STEP - 1);
    release();
    await quick;
    pass(SLOW_STEP);
    expect(steps.at(-1)).toBe("");
  });
});
