// `aula check`: the `held-picture-speech` warning gives the seconds of the narrator's clock, not
// an estimate from the written words.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { initG2p, loadEngine } from "@beff/aula-core/run";
import { Capabilities } from "@beff/diy";
import {
  type AulaVoiceModel,
  britishPhonemizer,
  KOKORO_VOCAB,
  processRunStorage,
  runStorageCapabilities,
  tryTimeAulaVoice,
} from "@beff/aula-narration";
import { beforeAll, expect, test } from "vitest";

import type { ClockCapability, FsCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";
import { check } from "./commands.ts";
import project from "./fixtures/held-picture/index.ts";
import { oneNarrator } from "@beff/aula-narration";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** A fake model: each token lasts 10 frames (0.125 s). The words come from the real G2P. */
const model: AulaVoiceModel = {
  speak: (ids) => ({ audio: new Float32Array(ids.length * 3000).fill(0.25), durations: ids.map(() => 10) }),
};
const parts = { model, phonemize: britishPhonemizer(new Set(KOKORO_VOCAB.keys())) };

beforeAll(async () => {
  await loadEngine();
  await initG2p();
});

test("held-picture-speech gives the seconds of the narrator's word times", async () => {
  // The paragraph cue: the two says, as the engine splits them.
  const words = Array.from({ length: 2 }, () => ["Node.js", "reads", "1,024", "GPU", "rows."]).flat();
  const timed = await tryTimeAulaVoice(runStorageCapabilities(processRunStorage), parts, words, {
    sentences: [0, 5],
    sentencePause: 1,
  });
  if (timed._tag === "Left" || timed.right.words === null) throw new Error("no word times");
  const { samples, sampleRate, words: times } = timed.right;
  // The hold is both says: from the first word to the end of the speech.
  const seconds = samples / sampleRate - (times[0]?.start ?? 0);
  expect(seconds).toBeGreaterThan(14);

  const out: string[] = [];
  const capabilities = Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: { out: (line) => void out.push(line), write: (text) => void out.push(text), err: () => undefined },
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("check does not speak")),
      time: () => Promise.reject(new Error("check uses tryTime")),
      tryTime: (runStorage, cue, text) => tryTimeAulaVoice(runStorage, parts, cue, text),
    }),
  });
  await check(capabilities, ROOT, project, [], true);
  expect(JSON.parse(out.join(""))).toMatchObject({
    findings: expect.arrayContaining([
      expect.objectContaining({
        code: "held-picture-speech",
        message: `this picture holds for ${seconds.toFixed(0)} s of speech across 2 spoken lines`,
      }),
    ]),
  });
});
