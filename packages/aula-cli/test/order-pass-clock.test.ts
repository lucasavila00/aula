// The cues go to the narrator during the order pass (#1167): `check`, `timeline` and `preview`
// time the cues while the order pass runs its checks, and the order pass pauses between chapters
// (`clock.pause`) so that the pool can send them. An error of the order pass is still the result,
// with the same output, while cues are in work.
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { fileURLToPath } from "node:url";

import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import { type Timing, type NarratorCapability } from "aula-voice";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import { collectingLog, oneNarrator, testFs } from "./fixtures/capabilities.ts";
import { check, timeline } from "../src/commands.ts";
import errors from "./fixtures/errors/index.ts";
import notes from "./fixtures/notes/index.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import { stillClock } from "./fixtures/clock.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** A clock of 17 characters a second, with no word times. */
const timing = (words: readonly string[]): Timing => ({
  samples: words.join(" ").length * 6,
  sampleRate: 100,
});

/** The capabilities of a command: `events` gets "pause" for each pause of the order pass and "cue"
 * for each cue that the narrator gets, `out` the output. The narrator answers a cue with `answer`. */
function capabilities(
  events: string[],
  out: string[],
  answer: (words: readonly string[]) => Promise<Timing>,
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
    clock: {
      ...stillClock,
      pause: () => {
        events.push("pause");
        // The pause of a real clock awaits the event loop, so the cue work (which resolves in
        // promise jobs) reaches the narrator before the order pass continues.
        return new Promise((done) => setImmediate(done));
      },
    },
    fs: testFs,
    log: collectingLog(out, out),
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("check does not speak")),
      time: (words) => {
        events.push("cue");
        return answer(words);
      },
      tryTime: async (words) => {
        events.push("cue");
        return { tag: "timing" as const, val: await answer(words) };
      },
      predict: async (words) => {
        events.push("cue");
        return { tag: "timing" as const, val: await answer(words) };
      },
    }),
  });
}

test("check: the first cue reaches the narrator before the order pass ends", async () => {
  await using _opened = await videoRun(await nodeEngine());
  const events: string[] = [];
  const out: string[] = [];
  expect(
    await check(
      capabilities(events, out, (words) => Promise.resolve(timing(words))),
      ROOT,
      ROOT,
      await resolvedVideo(notes),
      [],
      false,
      [],
    ),
  ).toBe(true);
  const first = events.indexOf("cue");
  expect(first).toBeGreaterThanOrEqual(0);
  // A pause after the first cue: the order pass still had chapters to check.
  expect(events.lastIndexOf("pause")).toBeGreaterThan(first);
});

/** The narrators of the error test: one answers, one never answers, one fails. */
const answers: Record<string, (words: readonly string[]) => Promise<Timing>> = {
  answers: (words) => Promise.resolve(timing(words)),
  "never answers": () => new Promise<Timing>(() => undefined),
  fails: () => Promise.reject(new Error("the narrator broke")),
};

for (const command of ["check", "timeline"] as const) {
  test(`${command}: an error of the order pass is the result, with the same output, while cues are in work`, async () => {
    await using _opened = await videoRun(await nodeEngine());
    const outputs = new Map<string, string>();
    for (const [name, answer] of Object.entries(answers)) {
      const events: string[] = [];
      const out: string[] = [];
      const caps = capabilities(events, out, answer);
      const project = await resolvedVideo(errors);
      const ok =
        command === "check"
          ? await check(caps, ROOT, ROOT, project, ["3"], false, [])
          : await timeline(caps, ROOT, ROOT, project, ["3"], false);
      expect(ok).toBe(false);
      // The narrator got cues before the order pass found the error.
      expect(events).toContain("cue");
      outputs.set(name, out.join("\n"));
    }
    const output = outputs.get("answers") ?? "";
    expect(output).toContain("error[thrown]: video errors, chapter 3: the updater broke");
    expect(outputs.get("never answers")).toBe(output);
    expect(outputs.get("fails")).toBe(output);
  });
}
