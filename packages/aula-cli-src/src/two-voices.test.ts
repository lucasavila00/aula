// `aula check` with a voice other than aula-voice times two clocks (#1068): the cues of both
// voices go to the narrator at once, before the check reads either clock. So the pool has the
// cues of both voices at the same time.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import type { Voice } from "@beff/aula-core";
import type { Timing } from "@beff/aula-narration";
import { expect, test } from "vitest";

import type { ClockCapability, FsCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";
import { check } from "./commands.ts";
import notes from "./fixtures/notes/index.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

test("check with another voice gives the cues of both voices before either clock ends", async () => {
  /** The cues that wait, with their voice and how to end them. */
  const held: { voice: Voice; end: () => void }[] = [];
  const capabilities = Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: { out: () => undefined, write: () => undefined, err: () => undefined },
    narrator: {
      files: () => Promise.resolve({ _tag: "Right", right: undefined }),
      of: (voice) => ({
        speak: () => Promise.reject(new Error("check does not speak")),
        time: () => Promise.reject(new Error("check uses tryTime")),
        tryTime: (_storage, words) => {
          const timing: Timing = { samples: words.join(" ").length * 6, sampleRate: 100, words: null, sentences: null };
          const { promise, resolve } = Promise.withResolvers<{ _tag: "Right"; right: Timing }>();
          held.push({ voice, end: () => resolve({ _tag: "Right", right: timing }) });
          return promise;
        },
      }),
    },
  });
  const checking = check(capabilities, ROOT, notes, [], false, "phonon/zoey");
  const voices = (): Set<Voice> => new Set(held.map((cue) => cue.voice));
  for (let wait = 0; wait < 100 && voices().size < 2; wait++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  // No clock ended: each cue waits. The cues of both voices are there.
  expect(voices()).toEqual(new Set(["phonon/zoey", "aula/aula"]));
  const count = held.length;
  for (const cue of held) cue.end();
  await checking;
  // The two clocks gave every cue at once: none came after the first ended.
  expect(held).toHaveLength(count);
});
