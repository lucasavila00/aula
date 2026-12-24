// The prepared speech of a site as a host gives it, with no model: the speech of a sentence is silence with even
// word times.
import { readFileSync } from "node:fs";

import { getEngine } from "aula-engine";
import type { BuildBuilt } from "aula-engine/contract";
import { pageEngine, siteSpeech } from "aula-engine/test";

/** The speech of each sentence of the site of the metadata `file` by `voice`: the bytes of a name, or null for a name
 * that is not of the site. A word is `word` seconds. */
export async function preparedSpeech(
  file: string,
  voice: string,
  word: number,
): Promise<(hash: string) => Uint8Array | null | undefined> {
  const built: BuildBuilt = JSON.parse(readFileSync(file, "utf8"));
  const speech = new Map((await siteSpeech(voice, built)).map(({ hash, key }) => [hash, key.sentence.words]));
  const { site, tts } = getEngine(await pageEngine());
  const samples = word * site.catalog().sampleRate;
  return (hash) => {
    const words = speech.get(hash);
    if (words == null) return null;
    return tts.speechBytes({
      samples: new Float32Array(words.length * samples),
      words: Uint32Array.from(words, (_, i) => i * samples),
    });
  };
}
