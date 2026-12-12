// The clocks of a run with a voice other than aula-voice (#1068): `aula timeline` times two
// clocks, the voice of the run first and aula-voice after it (#1365: its cues fill the pool, and
// the aula clock of a Phonon cue comes back with its timing, so in the CLI no aula task is
// enqueued at all). `aula check` times one clock, the predicted clock (#1362): it is aula-voice's,
// whatever the voice of the run, and it makes no sound.
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import type { Voice } from "@beff/aula-core";
import type { Timing } from "@beff/aula-narration";
import { expect, test } from "vitest";

import type { ClockCapability, FsCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";
import { silentLog, testFs } from "./fixtures/capabilities.ts";
import { check, timeline } from "./commands.ts";
import notes from "./fixtures/notes/index.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The clock of a cue from the length of its words. */
const timing = (words: readonly string[]): Timing => ({
  samples: words.join(" ").length * 6,
  sampleRate: 100,
  words: null,
  sentences: null,
});

/** The capabilities of a command whose narrators answer with `answer`. */
function capabilities(
  answer: (voice: Voice, words: readonly string[]) => Promise<Timing>,
): Capabilities<ClockCapability | FsCapability | LogCapability | NarratorCapability> {
  return Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: testFs,
    log: silentLog,
    narrator: {
      files: () => Promise.resolve({ _tag: "Right", right: undefined }),
      of: (voice) => ({
        speak: () => Promise.reject(new Error("check and timeline do not speak")),
        time: () => Promise.reject(new Error("check and timeline do not time the sound")),
        tryTime: async (_storage, words) => ({ _tag: "Right", right: await answer(voice, words) }),
        predict: async (_storage, words) => ({ _tag: "Right", right: await answer(voice, words) }),
      }),
    },
  });
}

test("timeline with another voice clocks its voice first and aula-voice after it", async () => {
  /** The cues that wait, with their voice and how to end them. */
  const held: { voice: Voice; end: () => void }[] = [];
  const running = timeline(
    capabilities((voice, words) => {
      const { promise, resolve } = Promise.withResolvers<Timing>();
      held.push({ voice, end: () => resolve(timing(words)) });
      return promise;
    }),
    ROOT,
    notes,
    [],
    false,
    "phonon/zoey",
  );
  const voices = (): Set<Voice> => new Set(held.map((cue) => cue.voice));
  for (let wait = 0; wait < 100 && voices().size < 1; wait++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  // No clock ended: each cue waits. Only the cues of the voice of the run are there: aula-voice
  // is clocked after it (#1365), so its cues go to the narrator only when the first clock ends.
  expect(voices()).toEqual(new Set(["phonon/zoey"]));
  for (const cue of held) cue.end();
  for (let wait = 0; wait < 100 && !voices().has("aula/aula"); wait++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(voices()).toEqual(new Set(["phonon/zoey", "aula/aula"]));
  const count = held.length;
  for (const cue of held) cue.end();
  await running;
  // The aula clock gave every cue at once: none came after it ended.
  expect(held).toHaveLength(count);
});

test("check with another voice times each cue once, on the predicted clock of aula-voice", async () => {
  /** The voices whose files the check asked for, and the voice of each predicted clock. */
  const files: Voice[] = [];
  const predicted: Voice[] = [];
  const base = capabilities((voice, words) => {
    predicted.push(voice);
    return Promise.resolve(timing(words));
  });
  const narrators = {
    ...base.narrator,
    files: (voice: Voice) => {
      files.push(voice);
      return Promise.resolve({ _tag: "Right" as const, right: undefined });
    },
  };
  const checking = check(
    Capabilities.extend(base, Capabilities.create<NarratorCapability>({ narrator: narrators })),
    ROOT,
    notes,
    [],
    false,
    "phonon/zoey",
  );
  expect(await checking).toBe(true);
  // The narration of the fixture: its title, its headings and its paragraphs. Each cue is timed
  // once, by aula-voice, and no file of the voice of the run is asked for.
  expect(predicted.length).toBeGreaterThan(3);
  expect(new Set(predicted)).toEqual(new Set(["aula/aula"]));
  expect(files).toEqual(["aula/aula"]);
});
