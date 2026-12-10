// `aula timeline` prints the camera mode of each chapter under its metaphor, and gives it in
// `--json`: the text review checks the camera against the metaphor (REVIEW.md 3.7).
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
import { timeline } from "./commands.ts";
import project from "./fixtures/camera/index.ts";
import { oneNarrator } from "@beff/aula-narration";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** A fake model: each token lasts one frame. */
const model: AulaVoiceModel = {
  speak: (ids) => ({ audio: new Float32Array(ids.length * 300).fill(0.25), durations: ids.map(() => 1) }),
};
const parts = { model, phonemize: britishPhonemizer(new Set(KOKORO_VOCAB.keys())) };
const storage = runStorageCapabilities(processRunStorage);

beforeAll(async () => {
  await loadEngine();
  await initG2p();
});

/** The capabilities of the CLI with the narrator of the real G2P and the fake model. */
function capabilities(
  out: string[],
): Capabilities<ClockCapability | FsCapability | LogCapability | NarratorCapability> {
  return Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: { out: (line) => void out.push(line), write: (text) => void out.push(text), err: () => undefined },
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("timeline does not speak")),
      time: async (words, text) => {
        const timed = await tryTimeAulaVoice(storage, parts, words, text);
        if (timed._tag === "Left") throw new Error("no spoken sound");
        return timed.right;
      },
      tryTime: (runStorage, words, text) => tryTimeAulaVoice(runStorage, parts, words, text),
    }),
  });
}

const MODES = ["push-in", "drift", "breathe", "off"] as const;
const CHAPTERS = MODES.map((mode) => `camera-${mode}`);

test("timeline prints the camera mode of each chapter under its metaphor", async () => {
  const out: string[] = [];
  await timeline(capabilities(out), ROOT, project, CHAPTERS, false);
  const text = out.join("");
  const sections = text.split(/^## /m).slice(1, 1 + MODES.length);
  expect(sections.map((s) => s.split("\n").slice(0, 3))).toEqual(
    MODES.map((mode, i) => [CHAPTERS[i], `Metaphor: a square for ${mode}`, `Camera: ${mode}`]),
  );
});

test("timeline --json gives the camera mode of each chapter", async () => {
  const out: string[] = [];
  await timeline(capabilities(out), ROOT, project, CHAPTERS, true);
  const json: unknown = JSON.parse(out.join(""));
  expect(json).toMatchObject({ chapters: MODES.map((camera, i) => ({ name: CHAPTERS[i], camera })) });
});

test("timeline gives the error of a chapter with no camera mode, and exits with an error", async () => {
  const out: string[] = [];
  expect(await timeline(capabilities(out), ROOT, project, ["no-camera"], true)).toBe(false);
  const json: unknown = JSON.parse(out.join(""));
  expect(json).toMatchObject({ errors: expect.any(Number), chapters: [{ name: "no-camera" }] });
  expect(out.join("")).toContain('"code": "chapter-no-camera"');
});
