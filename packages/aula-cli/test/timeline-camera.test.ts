// `aula timeline` prints the camera mode of each chapter under its metaphor, and gives it in
// `--json`: the text review checks the camera against the metaphor (REVIEW.md 3.7).
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { fileURLToPath } from "node:url";

import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import { Capabilities } from "@beff/diy";
import { oneNarrator } from "aula-voice";
import { beforeAll, expect, test } from "vitest";

import type { NarratorCapability } from "../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, fakeNarrator, testFs } from "./fixtures/capabilities.ts";
import { timeline } from "../src/commands.ts";
import project from "./fixtures/camera/index.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const narrator = fakeNarrator(300);

beforeAll(async () => {});

/** The capabilities of the CLI with the fake narrator. */
function capabilities(
  out: string[],
): Capabilities<
  | AssetsCapability
  | ClockCapability
  | FsCapability
  | RunStorageCapability
  | LogCapability
  | NarratorCapability
  | TexCapability
> {
  return Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | TexCapability
  >({
    ...tested,
    clock: stillClock,
    fs: testFs,
    log: collectingLog(out, null),
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("timeline does not speak")),
      time: () => Promise.reject(new Error("timeline does not time the sound")),
      tryTime: () => Promise.reject(new Error("timeline does not time the sound")),
      predict: (words, text) => narrator.predict(words, text),
    }),
  });
}

const MODES = ["push-in", "drift", "breathe", "off"] as const;
const CHAPTERS = MODES.map((mode) => `camera-${mode}`);
const NUMBERS = MODES.map((_, i) => String(i + 1));

test("timeline prints the camera mode of each chapter under its metaphor", async () => {
  await using run = await videoRun(await nodeEngine());
  const out: string[] = [];
  await timeline(capabilities(out), ROOT, ROOT, await resolvedVideo(project), NUMBERS, false);
  const text = out.join("");
  const sections = text.split(/^## /m).slice(1, 1 + MODES.length);
  expect(sections.map((s) => s.split("\n").slice(0, 3))).toEqual(
    MODES.map((mode, i) => [CHAPTERS[i], `Metaphor: a square for ${mode}`, `Camera: ${mode}`]),
  );
});

test("timeline --json gives the camera mode of each chapter", async () => {
  await using run = await videoRun(await nodeEngine());
  const out: string[] = [];
  await timeline(capabilities(out), ROOT, ROOT, await resolvedVideo(project), NUMBERS, true);
  const json: unknown = JSON.parse(out.join(""));
  expect(json).toMatchObject({ chapters: MODES.map((camera, i) => ({ name: CHAPTERS[i], camera })) });
});

test("timeline gives the error of a chapter with no camera mode, and exits with an error", async () => {
  await using run = await videoRun(await nodeEngine());
  const out: string[] = [];
  expect(await timeline(capabilities(out), ROOT, ROOT, await resolvedVideo(project), ["5"], true)).toBe(false);
  const json: unknown = JSON.parse(out.join(""));
  expect(json).toMatchObject({ errors: expect.any(Number), chapters: [{ name: "no-camera" }] });
  expect(out.join("")).toContain('"code": "chapter-no-camera"');
});
