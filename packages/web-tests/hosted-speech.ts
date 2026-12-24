// The speech of `HOSTED_SITE` as a host has it, with no model: the speech of a sentence is silence with a word each
// second.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { getEngine } from "aula-engine";
import type { BuildBuilt } from "aula-engine/contract";
import { pageEngine, siteSpeech } from "aula-engine/test";

import { HOSTED_METADATA, HOSTED_SPEECH } from "./sites.ts";

/** Writes the speech of each sentence of `HOSTED_SITE` into `HOSTED_SPEECH`. */
export async function writeHostedSpeech(): Promise<void> {
  const built: BuildBuilt = JSON.parse(readFileSync(HOSTED_METADATA, "utf8"));
  const { catalog, tts } = getEngine(await pageEngine());
  const second = catalog.sampleRate;
  rmSync(HOSTED_SPEECH, { recursive: true, force: true });
  mkdirSync(HOSTED_SPEECH, { recursive: true });
  for (const { hash, key } of await siteSpeech(built)) {
    const { words } = key.sentence;
    const speech = tts.speechBytes({
      samples: new Float32Array(words.length * second),
      words: Uint32Array.from(words, (_, i) => i * second),
    });
    writeFileSync(path.join(HOSTED_SPEECH, hash), speech);
  }
}
