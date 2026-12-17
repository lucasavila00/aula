// `aula check`: the clock of a paragraph that the rules read (`held-picture-speech` of
// @beff/aula-method) gives the seconds of the predicted clock (the word times of the narrator),
// not an estimate from the written words.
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
import { check } from "../src/commands.ts";
import project from "./fixtures/held-picture/index.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

// Each word lasts 1.5 s.
const narrator = fakeNarrator(36_000);

beforeAll(async () => {});

test("the clock of a paragraph gives the start of each say from the narrator's word times", async () => {
  await using run = await videoRun(await nodeEngine());
  // The paragraph cue: the two says, as the engine splits them.
  const words = Array.from({ length: 2 }, () => ["Node.js", "reads", "1,024", "GPU", "rows."]).flat();
  const timed = await narrator.predict(words, {
    plain: [words.join(" ")],
    sentences: [0, 5],
    sentencePause: 1,
  });
  if (timed._tag === "Left" || timed.right.words == null) throw new Error("no word times");
  const { samples, sampleRate, words: times } = timed.right;
  // The hold is both says: from the first word to the end of the speech.
  const seconds = (samples - (times[0] ?? 0)) / sampleRate;
  expect(seconds).toBeGreaterThan(14);

  const out: string[] = [];
  const capabilities = Capabilities.create<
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
      speak: () => Promise.reject(new Error("check does not speak")),
      time: () => Promise.reject(new Error("check uses predict")),
      tryTime: () => Promise.reject(new Error("check uses predict")),
      predict: (cue, text) => narrator.predict(cue, text),
    }),
  });
  await check(capabilities, ROOT, ROOT, await resolvedVideo(project), [], true, []);
  const parsed: unknown = JSON.parse(out.join(""));
  const findings: unknown = typeof parsed === "object" && parsed != null ? Reflect.get(parsed, "findings") : [];
  const messages = (Array.isArray(findings) ? findings : []).map((f: unknown) =>
    typeof f === "object" && f != null ? String(Reflect.get(f, "message")) : "",
  );
  const paragraph = messages.find((message) => message.includes("word times true"));
  const says = (paragraph?.split("says at ")[1] ?? "").split(" ").map(Number);
  // The picture holds from the first word of the first say to the end of the speech.
  expect(says).toHaveLength(3);
  expect(((says[2] ?? 0) - (says[0] ?? 0)).toFixed(0)).toBe(seconds.toFixed(0));
});
