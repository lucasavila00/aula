import { expect, test } from "vitest";

import { catalogVoice } from "aula-engine";

import { CATALOG } from "../fixtures/catalog.ts";

import { type VoiceLoad, voiceLoads } from "../../src/narrator/voice-load.ts";

/** The voices of the tests, from the catalog. */
const aula = catalogVoice(CATALOG, "aula/george");
const maeve = catalogVoice(CATALOG, "phonon/maeve");
const hugh = catalogVoice(CATALOG, "phonon/hugh");

test("the load of a Phonon voice shows from its first cue to its first answer, with its bytes", () => {
  const shown: (VoiceLoad | null | undefined)[] = [];
  const loads = voiceLoads((load) => shown.push(load));
  const [weights] = maeve.files;
  if (!weights) throw new Error("no file");
  const total = maeve.files.reduce((sum, file) => sum + file.bytes, 0);
  loads.asked(aula);
  expect(shown).toEqual([]);
  loads.asked(maeve);
  loads.asked(maeve);
  loads.progress(weights, 1000);
  loads.answered(maeve);
  loads.asked(maeve);
  expect(shown).toEqual([
    { voice: "phonon/maeve", name: "Maeve", step: "download", received: 0, total },
    { voice: "phonon/maeve", name: "Maeve", step: "download", received: 1000, total },
    null,
  ]);
});

test("a pick shows the load before the first cue: the download, then the start until the first answer", () => {
  const shown: (VoiceLoad | null | undefined)[] = [];
  const loads = voiceLoads((load) => shown.push(load));
  const files = hugh.files;
  const total = files.reduce((sum, file) => sum + file.bytes, 0);
  loads.pick(hugh);
  for (const file of files) loads.progress(file, file.bytes);
  // The build asks the first cue of the voice, and drops a cue of the voice before it.
  loads.asked(hugh);
  loads.asked(hugh);
  loads.ended(hugh);
  expect(shown.at(-1)).toEqual({ voice: "phonon/hugh", name: "Hugh", step: "start" });
  loads.answered(hugh);
  loads.ended(hugh);
  expect(shown[0]).toEqual({ voice: "phonon/hugh", name: "Hugh", step: "download", received: 0, total });
  expect(shown.slice(-2)).toEqual([{ voice: "phonon/hugh", name: "Hugh", step: "start" }, null]);
  // A voice that answered does not load again.
  loads.pick(hugh);
  expect(shown.at(-1)).toBeNull();
});

test("Cancel hides the load, and the files that arrive after it show nothing", () => {
  const shown: (VoiceLoad | null | undefined)[] = [];
  const loads = voiceLoads((load) => shown.push(load));
  const [weights] = maeve.files;
  if (!weights) throw new Error("no file");
  loads.asked(maeve);
  loads.cancel();
  loads.progress(weights, 5);
  expect(shown.at(-1)).toBeNull();
  expect(shown).toHaveLength(2);
});
