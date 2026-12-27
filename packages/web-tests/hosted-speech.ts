// The speech of a site as a host has it, with no model: the speech of a sentence is silence, and each word has the same
// length.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { getEngine } from "aula-engine";
import type { BuildBuilt } from "aula-engine/contract";
import { pageEngine, type ServerVoice, siteSpeech } from "aula-engine/test";

/** The voice of the speech server of the host. fixtures/server-voice names it. */
const MAEVE: ServerVoice = {
  id: "acme/maeve",
  name: "Maeve",
  gender: "female",
  locale: "en-GB",
  description: "A sparky voice.",
  version: "1",
};

/** Writes the speech of each sentence of the site with the metadata `metadata`, and the voices of the speech server, into
 * the folder `folder`, as `aula mix` reads them: a word takes `seconds`. */
export async function writeHostedSpeech(metadata: string, folder: string, seconds: number): Promise<void> {
  const built: BuildBuilt = JSON.parse(readFileSync(metadata, "utf8"));
  const { catalog, tts } = getEngine(await pageEngine());
  const word = Math.round(catalog.sampleRate * seconds);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "voices.json"), JSON.stringify({ voices: [MAEVE] }));
  for (const { hash, key } of await siteSpeech(built, [MAEVE])) {
    const { words } = key.sentence;
    const speech = tts.speechBytes({
      samples: new Float32Array(words.length * word),
      words: Uint32Array.from(words, (_, i) => i * word),
    });
    writeFileSync(path.join(folder, hash), speech);
  }
}
