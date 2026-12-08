import { expect, test } from "vitest";

import { VOICES } from "@beff/aula-narration";

import { type VoiceLoad, voiceLoads } from "./voice-load.ts";

test("the load of a Phonon voice shows from its first cue to its first answer, with its bytes", () => {
  const shown: (VoiceLoad | null)[] = [];
  const loads = voiceLoads((load) => shown.push(load));
  const [weights] = VOICES["phonon/maeve"].files;
  if (!weights) throw new Error("no file");
  const total = VOICES["phonon/maeve"].files.reduce((sum, file) => sum + file.bytes, 0);
  loads.asked("aula-voice");
  expect(shown).toEqual([]);
  loads.asked("phonon/maeve");
  loads.asked("phonon/maeve");
  loads.progress(weights, 1000);
  loads.answered("phonon/maeve");
  loads.asked("phonon/maeve");
  expect(shown).toEqual([
    { voice: "phonon/maeve", received: 0, total },
    { voice: "phonon/maeve", received: 1000, total },
    null,
  ]);
});

test("Cancel hides the load, and the files that arrive after it show nothing", () => {
  const shown: (VoiceLoad | null)[] = [];
  const loads = voiceLoads((load) => shown.push(load));
  const [weights] = VOICES["phonon/maeve"].files;
  if (!weights) throw new Error("no file");
  loads.asked("phonon/maeve");
  loads.cancel();
  loads.progress(weights, 5);
  expect(shown.at(-1)).toBeNull();
  expect(shown).toHaveLength(2);
});
