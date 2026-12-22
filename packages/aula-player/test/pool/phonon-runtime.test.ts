import { expect, test } from "vitest";
import { videoRun } from "@beff/aula";

import { memoryStorage } from "aula-engine";
import { voiceNarrator, type PhononRuntime } from "aula-voice";
import { Model } from "phonon-tts/raw";

import { oneThreadRuntime, type ThreadBuild, threadRuntime } from "../../src/pool/phonon-runtime.ts";
import { PHONON_WASM, sharedModule } from "../../src/pool/phonon-wasm.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of a test. */
const tested = await pageEngine();

/** The bag of a test with the Phonon runtime `phonon`: each hosted file is one byte. */
const bagWith = (phonon: () => Promise<PhononRuntime>, runStorage: ReturnType<typeof memoryStorage>) => ({
  ...tested,
  assets: { ...tested.assets, hosted: () => Promise.resolve({ _tag: "Right" as const, right: new Uint8Array(1) }) },
  phonon,
  runStorage,
});

test("a thread pool that does not start: the error of the cue names the voice and each step, and keeps each cause", async () => {
  const first = new Error("called `Result::unwrap_throw()` on an `Err` value");
  const build: ThreadBuild = {
    default: () => Promise.resolve(),
    initThreadPool: () => Promise.reject(first),
    start_cpu_pool: () => 0,
    Model,
  };
  await using runStorage = memoryStorage();
  // The smallest valid WebAssembly module: the fake build does not run it.
  const bag = bagWith(
    () =>
      threadRuntime(
        () => WebAssembly.compile(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])),
        4,
        3,
        () => Promise.resolve(build),
      ),
    runStorage,
  );
  await using _run = await videoRun(bag);
  const words = ["It", "runs."];
  await expect(
    voiceNarrator(bag, "phonon/zoey", "en").speak(words, { plain: words, sentences: [0], sentencePause: 1 }),
  ).rejects.toMatchObject({
    message: expect.stringMatching(/^phonon\/zoey: runtime load failed: thread pool start failed: called `Result/),
    cause: { message: expect.stringMatching(/^thread pool start failed:/), cause: first },
  });
});

test("a worker that gets no compiled module from the page: the error of the cue names the voice, the step and the shared name", async () => {
  await using runStorage = memoryStorage();
  const bag = bagWith(
    () => oneThreadRuntime(() => Promise.resolve(sharedModule(new ArrayBuffer(8), PHONON_WASM.one))),
    runStorage,
  );
  await using _run = await videoRun(bag);
  const words = ["It", "runs."];
  await expect(
    voiceNarrator(bag, "phonon/zoey", "en").speak(words, { plain: words, sentences: [0], sentencePause: 1 }),
  ).rejects.toThrow(
    /^phonon\/zoey: runtime load failed: wasm load failed: the page shared no compiled module phonon-wasm$/,
  );
});
