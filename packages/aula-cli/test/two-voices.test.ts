// `check`, `timeline` and `preview` time the narration only with aula-voice's durations (#1384):
// they ask the narrators capability only for `aula/aula`, never call `speak` (nor the clock of the
// sound, `time`/`tryTime`), and never read the narrator of the theme. So `check` and `timeline`
// give the same result with a Phonon narrator in the theme and with none (aula-voice, the default).
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { m, DEFAULT_VOICE, videoRun } from "@beff/aula";
import type { ResolvedVideo, Voice } from "@beff/aula";
import type { Narrator, Narrators, Timing } from "aula-voice";
import { Capabilities } from "@beff/diy";
import { fakePool, poolRun, renderReply } from "./fixtures/test-pool.ts";
import { expect, test } from "vitest";

import type { EnvCapability, NarratorCapability, ThreadCapability } from "../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, testFs } from "./fixtures/capabilities.ts";
import { check, preview, timeline } from "../src/commands.ts";
import { loadEntry } from "../src/video.ts";
import { videoOf } from "./root-video.ts";
import { nodeEngine } from "@beff/aula/node";
import { userCode } from "./user-code.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The video `voice-phonon` of the root `fixtures/` (its theme narrator is `phonon/maeve`), loaded
 * as the CLI loads a root: this shell package may not import the userspace example
 * (boundary.test.ts), so the root goes through `loadEntry` and no import names it. */
async function voicePhonon(): Promise<ResolvedVideo> {
  const caps = Capabilities.extend(
    Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>({
      ...tested,
      fs: testFs,
    }),
    userCode(),
  );
  const project = await videoOf(await loadEntry(caps, ROOT, path.join(ROOT, "fixtures")), "voice-phonon");
  expect(project.theme.narration.narrator).toBe("phonon/maeve");
  return project;
}

/** The clock of a cue from the length of its words. */
const timing = (words: readonly string[]): Timing => ({
  samples: words.join(" ").length * 6,
  sampleRate: 100,
  words: null,
  sentences: null,
});

type Draw =
  | AssetsCapability
  | RunStorageCapability
  | TexCapability
  | ClockCapability
  | EnvCapability
  | FsCapability
  | LogCapability
  | NarratorCapability
  | ThreadCapability;

/** A counting fake narrators capability: it records each voice it is asked for (`files` and `of`),
 * each `speak`, each clock of the sound (`time`/`tryTime`) and each predicted clock. The predicted
 * clock answers from the length of the words; the others fail, so a command that used them stops. */
function counting() {
  const state = { asked: [] as Voice[], spoken: 0, sound: 0, predicted: 0 };
  const narrator: Narrator = {
    speak: () => {
      state.spoken += 1;
      return Promise.reject(new Error("check, timeline and preview do not speak"));
    },
    time: () => {
      state.sound += 1;
      return Promise.reject(new Error("check, timeline and preview do not time the sound"));
    },
    tryTime: () => {
      state.sound += 1;
      return Promise.reject(new Error("check, timeline and preview do not time the sound"));
    },
    predict: async (words) => {
      state.predicted += 1;
      return { _tag: "Right" as const, right: timing(words) };
    },
  };
  const narrators: Narrators = {
    files: (voice: Voice) => {
      state.asked.push(voice);
      return Promise.resolve({ _tag: "Right" as const, right: undefined });
    },
    of: (voice: Voice) => {
      state.asked.push(voice);
      return narrator;
    },
  };
  return Object.assign(state, { narrators });
}

/** The capabilities of a command with the counting narrators `state` and the output `out`. */
function capabilities(state: ReturnType<typeof counting>, out: string[], temp: string): Capabilities<Draw> {
  return Capabilities.create<Draw>({
    ...tested,
    clock: stillClock,
    env: { variables: {}, temp, cores: 1, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    log: collectingLog(out, out),
    narrator: state.narrators,
    ...poolRun(fakePool(renderReply).pool),
  });
}

/** Only aula-voice was asked for, its durations timed the cues, and no sound was made. */
function expectPredictorOnly(state: ReturnType<typeof counting>): void {
  expect(state.asked).toEqual([DEFAULT_VOICE, DEFAULT_VOICE]);
  expect(state.spoken).toBe(0);
  expect(state.sound).toBe(0);
  expect(state.predicted).toBeGreaterThan(0);
}

test("check, timeline and preview of voice-phonon ask only for aula-voice and never speak", async () => {
  await using run = await videoRun(await nodeEngine());
  const phonon = await voicePhonon();
  await using work = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-predictor-only-"));

  const checked = counting();
  expect(await check(capabilities(checked, [], work.path), ROOT, ROOT, phonon, [], true, [])).toBe(true);
  expectPredictorOnly(checked);

  const timed = counting();
  expect(await timeline(capabilities(timed, [], work.path), ROOT, ROOT, phonon, [], true)).toBe(true);
  expectPredictorOnly(timed);

  const previewed = counting();
  expect(
    await preview(capabilities(previewed, [], work.path), ROOT, ROOT, phonon, path.join(work.path, "out"), [], false),
  ).toBe(true);
  expectPredictorOnly(previewed);
});

test("check and timeline give the same result with a Phonon narrator in the theme and with none", async () => {
  await using run = await videoRun(await nodeEngine());
  const phonon = await voicePhonon();
  // The example recommends `phonon/maeve` in its theme. With no narrator in the theme, the voice
  // is aula-voice, the default of `m.theme`: the same theme with `aula/aula` in that place.
  const noPhonon: ResolvedVideo = {
    ...phonon,
    theme: m.mergeTheme(phonon.theme, { narration: { narrator: "aula/aula" } }),
  };
  await using work = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-predictor-same-"));

  const checkWith = async (project: ResolvedVideo): Promise<string> => {
    const out: string[] = [];
    await check(capabilities(counting(), out, work.path), ROOT, ROOT, project, [], true, []);
    return out.join("");
  };
  expect(await checkWith(noPhonon)).toBe(await checkWith(phonon));

  const timelineWith = async (project: ResolvedVideo): Promise<string> => {
    const out: string[] = [];
    await timeline(capabilities(counting(), out, work.path), ROOT, ROOT, project, [], true);
    return out.join("");
  };
  expect(await timelineWith(noPhonon)).toBe(await timelineWith(phonon));
});
