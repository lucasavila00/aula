// `aula timeline` prints the camera mode of each chapter under its metaphor, and gives it in
// `--json`: the text review checks the camera against the metaphor (REVIEW.md 3.7).
import { fileURLToPath } from "node:url";

import { initG2p, loadEngine } from "@beff/aula-core/run";
import { Capabilities } from "@beff/diy";
import { predictAulaVoice, speakAulaVoice, speechNarrator } from "@beff/aula-narration";
import { beforeAll, expect, test } from "vitest";

import type { ClockCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import type { FsCapability } from "@beff/aula-video/node";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, fakeParts, testFs } from "./fixtures/capabilities.ts";
import { timeline } from "./commands.ts";
import project from "./fixtures/camera/index.ts";
import { oneNarrator } from "@beff/aula-narration";
import { resolvedVideo } from "@beff/aula-core/test-inputs";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const parts = fakeParts();
const fakeNarrator = speechNarrator(
  (words, text) => speakAulaVoice(parts, words, text),
  (runStorage, words, text) => predictAulaVoice(runStorage, parts, words, text),
);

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
    fs: testFs,
    log: collectingLog(out, null),
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("timeline does not speak")),
      time: () => Promise.reject(new Error("timeline does not time the sound")),
      tryTime: () => Promise.reject(new Error("timeline does not time the sound")),
      predict: (runStorage, words, text) => fakeNarrator.predict(runStorage, words, text),
    }),
  });
}

const MODES = ["push-in", "drift", "breathe", "off"] as const;
const CHAPTERS = MODES.map((mode) => `camera-${mode}`);

test("timeline prints the camera mode of each chapter under its metaphor", async () => {
  const out: string[] = [];
  await timeline(capabilities(out), ROOT, resolvedVideo(project), CHAPTERS, false);
  const text = out.join("");
  const sections = text.split(/^## /m).slice(1, 1 + MODES.length);
  expect(sections.map((s) => s.split("\n").slice(0, 3))).toEqual(
    MODES.map((mode, i) => [CHAPTERS[i], `Metaphor: a square for ${mode}`, `Camera: ${mode}`]),
  );
});

test("timeline --json gives the camera mode of each chapter", async () => {
  const out: string[] = [];
  await timeline(capabilities(out), ROOT, resolvedVideo(project), CHAPTERS, true);
  const json: unknown = JSON.parse(out.join(""));
  expect(json).toMatchObject({ chapters: MODES.map((camera, i) => ({ name: CHAPTERS[i], camera })) });
});

test("timeline gives the error of a chapter with no camera mode, and exits with an error", async () => {
  const out: string[] = [];
  expect(await timeline(capabilities(out), ROOT, resolvedVideo(project), ["no-camera"], true)).toBe(false);
  const json: unknown = JSON.parse(out.join(""));
  expect(json).toMatchObject({ errors: expect.any(Number), chapters: [{ name: "no-camera" }] });
  expect(out.join("")).toContain('"code": "chapter-no-camera"');
});
