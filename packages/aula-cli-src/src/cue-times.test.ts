// The kept cue times (#1224): the result of timing each cue is kept in a folder, so the next run of
// `aula timeline` (and `check`, `preview`) times only the cues that changed.
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { initG2p, loadEngine } from "@beff/aula-core/run";
import { Capabilities } from "@beff/diy";
import { type Narrators, oneNarrator, type TextCue, tryTimeAulaVoice } from "@beff/aula-narration";
import { keepingCueTimes, keptCueTimes } from "@beff/aula-narration/node";
import { beforeAll, expect, test } from "vitest";

import type { ClockCapability, FsCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, fakeParts, fakeStorage, testFs } from "./fixtures/capabilities.ts";
import { timeline } from "./commands.ts";
import project from "./fixtures/camera/index.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const CHAPTERS = ["camera-push-in", "camera-drift", "camera-breathe", "camera-off"];

const parts = fakeParts();
const storage = fakeStorage;
const files = Capabilities.create<FsCapability>({ fs: testFs });

beforeAll(async () => {
  await loadEngine();
  await initG2p();
});

/** The narrators with the real G2P and the fake model, with the cue times kept in `folder`: each
 * cue that is timed goes to `timed` (its words). */
function narrators(folder: string, timed: string[]): Narrators {
  return keepingCueTimes(
    oneNarrator({
      speak: () => Promise.reject(new Error("timeline does not speak")),
      time: () => Promise.reject(new Error("timeline uses tryTime")),
      tryTime: (runStorage, words, text) => {
        timed.push(words.join(" "));
        return tryTimeAulaVoice(runStorage, parts, words, text);
      },
    }),
    keptCueTimes(files, folder, "1.0.0"),
  );
}

/** The text of `aula timeline` of the camera chapters, and the cues that it timed. */
async function timelineIn(folder: string): Promise<{ text: string; timed: string[] }> {
  const out: string[] = [];
  const timed: string[] = [];
  const capabilities = Capabilities.extend(
    files,
    Capabilities.create<ClockCapability | LogCapability | NarratorCapability>({
      clock: stillClock,
      log: collectingLog(out, null),
      narrator: narrators(folder, timed),
    }),
  );
  await timeline(capabilities, ROOT, project, CHAPTERS, false);
  return { text: out.join(""), timed };
}

/** The text of a cue of `words`, one sentence with no pause. */
const textOf = (words: readonly string[]): TextCue => ({ plain: [words.join(" ")], sentences: [0], sentencePause: 0 });

test("a second run of timeline times no cue and prints the same text", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const first = await timelineIn(folder.path);
  expect(first.timed.length).toBeGreaterThan(0);
  const second = await timelineIn(folder.path);
  expect(second.timed).toEqual([]);
  expect(second.text).toBe(first.text);
});

test("a changed word times only its cue", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const time = async (cues: string[][]): Promise<string[]> => {
    const timed: string[] = [];
    const narrator = narrators(folder.path, timed).of("aula/aula");
    for (const words of cues) await narrator.tryTime(storage, words, textOf(words));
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

test("a damaged entry fails with its path", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const words = ["A", "square."];
  await narrators(folder.path, []).of("aula/aula").tryTime(storage, words, textOf(words));
  const [entry] = await fs.readdir(folder.path);
  if (entry === undefined) throw new Error("no entry was kept");
  const file = path.join(folder.path, entry);
  await fs.writeFile(file, '{"_tag": "Ri');
  await expect(narrators(folder.path, []).of("aula/aula").tryTime(storage, words, textOf(words))).rejects.toThrow(file);
});

test("concurrent writes of one key leave a valid entry", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const words = ["A", "square."];
  const timed: string[] = [];
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      narrators(folder.path, timed).of("aula/aula").tryTime(storage, words, textOf(words)),
    ),
  );
  expect(await fs.readdir(folder.path)).toHaveLength(1);
  const again: string[] = [];
  const kept = await narrators(folder.path, again).of("aula/aula").tryTime(storage, words, textOf(words));
  expect(again).toEqual([]);
  expect(kept).toEqual(results[0]);
});
