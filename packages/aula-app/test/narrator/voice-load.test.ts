import { expect, test } from "vitest";

import { VOICES } from "@beff/aula-narration";

import { type VoiceLoad, voiceLoads } from "../../src/narrator/voice-load.ts";

test("the load of a Phonon voice shows from its first cue to its first answer, with its bytes", () => {
  const shown: (VoiceLoad | null | undefined)[] = [];
  const loads = voiceLoads((load) => shown.push(load));
  const [weights] = VOICES["phonon/maeve"].files;
  if (!weights) throw new Error("no file");
  const total = VOICES["phonon/maeve"].files.reduce((sum, file) => sum + file.bytes, 0);
  loads.asked("aula/aula");
  expect(shown).toEqual([]);
  loads.asked("phonon/maeve");
  loads.asked("phonon/maeve");
  loads.progress(weights, 1000);
  loads.answered("phonon/maeve");
  loads.asked("phonon/maeve");
  expect(shown).toEqual([
    { voice: "phonon/maeve", step: "download", received: 0, total },
    { voice: "phonon/maeve", step: "download", received: 1000, total },
    null,
  ]);
});

test("a pick shows the load before the first cue: the download, then the start until the first answer", () => {
  const shown: (VoiceLoad | null | undefined)[] = [];
  const loads = voiceLoads((load) => shown.push(load));
  const files = VOICES["phonon/hugh"].files;
  const total = files.reduce((sum, file) => sum + file.bytes, 0);
  loads.pick("phonon/hugh");
  for (const file of files) loads.progress(file, file.bytes);
  // The build asks the first cue of the voice, and drops a cue of the voice before it.
  loads.asked("phonon/hugh");
  loads.asked("phonon/hugh");
  loads.ended("phonon/hugh");
  expect(shown.at(-1)).toEqual({ voice: "phonon/hugh", step: "start" });
  loads.answered("phonon/hugh");
  loads.ended("phonon/hugh");
  expect(shown[0]).toEqual({ voice: "phonon/hugh", step: "download", received: 0, total });
  expect(shown.slice(-2)).toEqual([{ voice: "phonon/hugh", step: "start" }, null]);
  // A voice that answered does not load again.
  loads.pick("phonon/hugh");
  expect(shown.at(-1)).toBeNull();
});

test("Cancel hides the load, and the files that arrive after it show nothing", () => {
  const shown: (VoiceLoad | null | undefined)[] = [];
  const loads = voiceLoads((load) => shown.push(load));
  const [weights] = VOICES["phonon/maeve"].files;
  if (!weights) throw new Error("no file");
  loads.asked("phonon/maeve");
  loads.cancel();
  loads.progress(weights, 5);
  expect(shown.at(-1)).toBeNull();
  expect(shown).toHaveLength(2);
});
