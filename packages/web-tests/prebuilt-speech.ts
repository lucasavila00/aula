// The speech of the prebuilt voices of a site as a host gives it, with no model: the speech of a sentence is silence with even
// word times.
import { readFileSync } from "node:fs";

import { fault, getEngine } from "aula-engine";
import type { BuildBuilt } from "aula-engine/contract";
import { pageEngine, siteSpeech, siteTimes } from "aula-engine/test";

/** The files of the speech of a prebuilt site. */
export interface PrebuiltSpeech {
  /** The bytes of a file by its name, or null for a name that is not of the site. */
  file: (name: string) => Uint8Array | null | undefined;
  /** The name of the times of each video, by its id. */
  times: ReadonlyMap<string, string>;
}

/** The speech of each sentence of the site of the metadata `file` by `voice`, and its times. A word is `word`
 * seconds. */
export async function prebuiltSpeech(file: string, voice: string, word: number): Promise<PrebuiltSpeech> {
  const built: BuildBuilt = JSON.parse(readFileSync(file, "utf8"));
  const spoken = new Map((await siteSpeech(voice, built)).map(({ hash, key }) => [hash, key.sentence.words]));
  const { catalog, tts } = getEngine(await pageEngine());
  const samples = word * catalog.sampleRate;
  const speech = (name: string): Uint8Array | null | undefined => {
    const words = spoken.get(name);
    if (words == null) return null;
    return tts.speechBytes({
      samples: new Float32Array(words.length * samples),
      words: Uint32Array.from(words, (_, i) => i * samples),
    });
  };
  const times = await siteTimes(voice, built, (name) => speech(name) ?? fault(`no speech ${name}`));
  const texts = new Map(times.map(({ name, text }) => [name, new TextEncoder().encode(text)]));
  return {
    file: (name) => texts.get(name) ?? speech(name),
    times: new Map(times.map(({ video, name }) => [video, name])),
  };
}
