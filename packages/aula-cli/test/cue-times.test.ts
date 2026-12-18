// The kept cue times (#1224): the result of timing each cue is kept in a folder, so the next run of
// `aula timeline` (and `check`, `preview`) times only the cues that changed. One run times a cue
// one time, and a new run on the same folder reads it.
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { type TexCapability, type AssetsCapability, memoryStorage, type RunStorageCapability } from "aula-engine";
import { Capabilities } from "@beff/diy";
import { type Narrators, type TextCue, type Timing, type NarratorCapability } from "aula-voice";
import { type FsCapability, keptPredict, keptTryTime } from "aula-voice/node";
import { beforeAll, expect, test } from "vitest";

import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, fakeNarrator, oneNarrator, testFs } from "./fixtures/capabilities.ts";
import { timeline } from "../src/commands.ts";
import project from "./fixtures/camera/index.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const CHAPTERS = ["1", "2", "3", "4"];

// The clock of the sound and the predicted clock differ, as a real voice's do: the predicted words
// are longer.
const sound = fakeNarrator(300);
const prediction = fakeNarrator(400);
const files = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>({
  ...tested,
  fs: testFs,
});

beforeAll(async () => {});

/** `given`, with its `tryTime` and `predict` kept in the folder `cues`, as the CLI keeps the cues
 * of the pool. Each call is a new run: its own `runStorage`. */
function keepingCueTimes(given: Narrators, cues: string): Narrators {
  const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
    ...tested,
    fs: testFs,
    runStorage: memoryStorage(),
  });
  return {
    ...given,
    of: (voice, language) => {
      const narrator = given.of(voice, language);
      return {
        ...narrator,
        tryTime: (words, text) =>
          keptTryTime(capabilities, cues, voice, language, words, text, () => narrator.tryTime(words, text)),
        predict: (words, text) =>
          keptPredict(capabilities, cues, language, words, text, () => narrator.predict(words, text)),
      };
    },
  };
}

/** The fake narrators, with the cue times kept in `folder`: each
 * cue that is timed goes to `timed` (its words), and each predicted clock goes to `predicted`. */
function narrators(folder: string, timed: string[], predicted: string[]): Narrators {
  return keepingCueTimes(
    oneNarrator({
      speak: () => Promise.reject(new Error("timeline does not speak")),
      time: () => Promise.reject(new Error("timeline does not time the sound")),
      tryTime: (words, text) => {
        timed.push(words.join(" "));
        return sound.tryTime(words, text);
      },
      predict: (words, text) => {
        predicted.push(words.join(" "));
        return prediction.predict(words, text);
      },
    }),
    folder,
  );
}

/** The text of `aula timeline` of the camera chapters, and the cues that it timed (on the
 * predicted clock, the only clock of `timeline` since #1384). */
async function timelineIn(folder: string): Promise<{ text: string; timed: string[] }> {
  const out: string[] = [];
  const timed: string[] = [];
  const capabilities = Capabilities.extend(
    files,
    Capabilities.create<
      AssetsCapability | ClockCapability | RunStorageCapability | LogCapability | NarratorCapability | TexCapability
    >({
      ...tested,
      clock: stillClock,
      log: collectingLog(out, null),
      narrator: narrators(folder, [], timed),
    }),
  );
  await timeline(capabilities, ROOT, ROOT, await resolvedVideo(project), CHAPTERS, false);
  return { text: out.join(""), timed };
}

/** The text of a cue of `words`, one sentence with no pause. */
const textOf = (words: readonly string[]): TextCue => ({ plain: [words.join(" ")], sentences: [0], sentencePause: 0 });

test("a second run of timeline times no cue and prints the same text", async () => {
  await using run = await videoRun(await nodeEngine());
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const first = await timelineIn(folder.path);
  expect(first.timed.length).toBeGreaterThan(0);
  const second = await timelineIn(folder.path);
  expect(second.timed).toEqual([]);
  expect(second.text).toBe(first.text);
});

test("a changed word times only its cue", async () => {
  await using run = await videoRun(await nodeEngine());
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const time = async (cues: string[][]): Promise<string[]> => {
    const timed: string[] = [];
    const narrator = narrators(folder.path, timed, []).of("aula/aula", "en");
    for (const words of cues) await narrator.tryTime(words, textOf(words));
    return timed;
  };
  await time([
    ["A", "red", "square."],
    ["It", "moves."],
  ]);
  expect(
    await time([
      ["A", "blue", "square."],
      ["It", "moves."],
    ]),
  ).toEqual(["A blue square."]);
});

test("the predicted clock of a cue is kept apart from the clock of its sound", async () => {
  await using run = await videoRun(await nodeEngine());
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const words = ["A", "square."];
  const first: string[] = [];
  const firstPredicted: string[] = [];
  const narrator = narrators(folder.path, first, firstPredicted).of("aula/aula", "en");
  const clock = await narrator.tryTime(words, textOf(words));
  const predicted = await narrator.predict(words, textOf(words));
  expect(first).toEqual(["A square."]);
  expect(firstPredicted).toEqual(["A square."]);
  // The same cue, another voice: the predicted clock is the same for each voice, so it is kept
  // once, and the clock of the sound is another entry.
  const second: string[] = [];
  const secondPredicted: string[] = [];
  const other = narrators(folder.path, second, secondPredicted).of("phonon/maeve", "en");
  expect(await other.predict(words, textOf(words))).toEqual(predicted);
  expect(second).toEqual([]);
  expect(secondPredicted).toEqual([]);
  expect(await fs.readdir(folder.path)).toHaveLength(2);
  expect(clock).not.toEqual(predicted);
});

test("a damaged entry fails with its path", async () => {
  await using run = await videoRun(await nodeEngine());
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const words = ["A", "square."];
  await narrators(folder.path, [], []).of("aula/aula", "en").tryTime(words, textOf(words));
  const [entry] = await fs.readdir(folder.path);
  if (entry == null) throw new Error("no entry was kept");
  const file = path.join(folder.path, entry);
  await fs.writeFile(file, '{"_tag": "Ri');
  await expect(narrators(folder.path, [], []).of("aula/aula", "en").tryTime(words, textOf(words))).rejects.toThrow(
    file,
  );
});

test("a cache entry of another shape fails with its path and is not timed from it", async () => {
  await using run = await videoRun(await nodeEngine());
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const words = ["A", "square."];
  await narrators(folder.path, [], []).of("aula/aula", "en").tryTime(words, textOf(words));
  const [entry] = await fs.readdir(folder.path);
  if (entry == null) throw new Error("no entry was kept");
  const file = path.join(folder.path, entry);
  // Valid JSON, another shape: the Beff parser of the kept timing rejects it (with the path),
  // instead of the wrong shape becoming timings.
  await fs.writeFile(file, '{"_tag": "Right", "right": {"samples": "x"}}');
  const timed: string[] = [];
  await expect(narrators(folder.path, timed, []).of("aula/aula", "en").tryTime(words, textOf(words))).rejects.toThrow(
    file,
  );
  expect(timed).toEqual([]);
});

test("concurrent writes of one key leave a valid entry", async () => {
  await using run = await videoRun(await nodeEngine());
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const words = ["A", "square."];
  const timed: string[] = [];
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      narrators(folder.path, timed, []).of("aula/aula", "en").tryTime(words, textOf(words)),
    ),
  );
  expect(await fs.readdir(folder.path)).toHaveLength(1);
  const again: string[] = [];
  const kept = await narrators(folder.path, again, []).of("aula/aula", "en").tryTime(words, textOf(words));
  expect(again).toEqual([]);
  expect(kept).toEqual(results[0]);
});

/** The aula clock of a cue and the Phonon clock that carries it as its `reference` (#1365). */
const aulaTiming: Timing = {
  samples: 4800,
  sampleRate: 24_000,
  words: [0, 2400],
  sentences: [0],
  spoken: 2,
};
const phononTiming: Timing = { ...aulaTiming, samples: 9600, reference: aulaTiming };

/** Fake narrators that count their `tryTime` calls: aula-voice gives `aulaTiming`, each other
 * voice gives `phononTiming`. */
function countingNarrators(calls: { count: number }): Narrators {
  const narratorFor = (timing: Timing) => ({
    speak: () => Promise.reject(new Error("keepingCueTimes test does not speak")),
    time: () => Promise.reject(new Error("keepingCueTimes test uses tryTime")),
    tryTime: () => {
      calls.count += 1;
      return Promise.resolve({ _tag: "Right" as const, right: timing });
    },
    predict: () => Promise.reject(new Error("keepingCueTimes test uses tryTime")),
  });
  return {
    of: (voice) => narratorFor(voice === "aula/aula" ? aulaTiming : phononTiming),
    files: () => Promise.resolve({ _tag: "Right" as const, right: undefined }),
  };
}

test("tryTime of phonon/hugh then of aula/aula on the same cue calls the inner narrator once", async () => {
  await using run = await videoRun(await nodeEngine());
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const calls = { count: 0 };
  const kept = keepingCueTimes(countingNarrators(calls), folder.path);
  const words = ["A", "square."];
  const phonon = await kept.of("phonon/hugh", "en").tryTime(words, textOf(words));
  const aula = await kept.of("aula/aula", "en").tryTime(words, textOf(words));
  expect(calls.count).toBe(1);
  expect(phonon).toEqual({ _tag: "Right", right: phononTiming });
  expect(aula).toEqual({ _tag: "Right", right: aulaTiming });
});

test("warm kept cue times serve the aula clock from the Phonon entry", async () => {
  await using run = await videoRun(await nodeEngine());
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const words = ["A", "square."];
  const firstCalls = { count: 0 };
  const first = keepingCueTimes(countingNarrators(firstCalls), folder.path);
  await first.of("phonon/hugh", "en").tryTime(words, textOf(words));
  await first.of("aula/aula", "en").tryTime(words, textOf(words));
  expect(firstCalls.count).toBe(1);
  const warmCalls = { count: 0 };
  const warm = keepingCueTimes(countingNarrators(warmCalls), folder.path);
  const phonon = await warm.of("phonon/hugh", "en").tryTime(words, textOf(words));
  const aula = await warm.of("aula/aula", "en").tryTime(words, textOf(words));
  expect(warmCalls.count).toBe(0);
  expect(phonon).toEqual({ _tag: "Right", right: phononTiming });
  expect(aula).toEqual({ _tag: "Right", right: aulaTiming });
});

test("one run times a cue one time, and a new run on the same folder times it no more", async () => {
  await using run = await videoRun(await nodeEngine());
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const words = ["A", "square."];
  const predicted: string[] = [];
  const narrator = narrators(folder.path, [], predicted).of("aula/aula", "en");
  const [first, second] = await Promise.all([
    narrator.predict(words, textOf(words)),
    narrator.predict(words, textOf(words)),
  ]);
  expect(second).toEqual(first);
  expect(predicted).toEqual(["A square."]);
  const again: string[] = [];
  expect(await narrators(folder.path, [], again).of("aula/aula", "en").predict(words, textOf(words))).toEqual(first);
  expect(again).toEqual([]);
});
