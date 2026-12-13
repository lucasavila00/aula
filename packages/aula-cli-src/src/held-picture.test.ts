// `aula check`: the clock of a paragraph that the rules read (`held-picture-speech` of
// @beff/aula-method) gives the seconds of the predicted clock (the word times of the narrator),
// not an estimate from the written words.
import { fileURLToPath } from "node:url";

import { initG2p, loadEngine } from "@beff/aula-core/run";
import { Capabilities } from "@beff/diy";
import { predictAulaVoice } from "@beff/aula-narration";
import { beforeAll, expect, test } from "vitest";

import type { ClockCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import type { FsCapability } from "@beff/aula-video/node";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, fakeParts, fakeStorage, testFs } from "./fixtures/capabilities.ts";
import { check } from "./commands.ts";
import project from "./fixtures/held-picture/index.ts";
import { oneNarrator } from "@beff/aula-narration";
import { resolvedVideo } from "@beff/aula-core/test-inputs";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

// Each token lasts 10 frames (0.125 s). The words come from the real G2P.
const parts = fakeParts(10);

beforeAll(async () => {
  await loadEngine();
  await initG2p();
});

test("the clock of a paragraph gives the start of each say from the narrator's word times", async () => {
  // The paragraph cue: the two says, as the engine splits them.
  const words = Array.from({ length: 2 }, () => ["Node.js", "reads", "1,024", "GPU", "rows."]).flat();
  const timed = await predictAulaVoice(fakeStorage, parts, words, {
    sentences: [0, 5],
    sentencePause: 1,
  });
  if (timed._tag === "Left" || timed.right.words == null) throw new Error("no word times");
  const { samples, sampleRate, words: times } = timed.right;
  // The hold is both says: from the first word to the end of the speech.
  const seconds = samples / sampleRate - (times[0]?.start ?? 0);
  expect(seconds).toBeGreaterThan(14);

  const out: string[] = [];
  const capabilities = Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: testFs,
    log: collectingLog(out, null),
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("check does not speak")),
      time: () => Promise.reject(new Error("check uses predict")),
      tryTime: () => Promise.reject(new Error("check uses predict")),
      predict: (runStorage, cue, text) => predictAulaVoice(runStorage, parts, cue, text),
    }),
  });
  await check(capabilities, ROOT, resolvedVideo(project), [], true);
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
