// aula-voice for the CLI: the narrator of `@beff/aula-narration/node` (aula's engine, aula-tts, the
// model of the browser too) and its weight file, with the effects of the CLI: the files, the
// download, and the line that names a download.

import type { Capabilities } from "@beff/diy";
import type { Narrator } from "@beff/aula-narration";
import {
  aulaVoiceWeightFile,
  createAulaVoice as aulaVoice,
  type Fetch,
  type NarratorOptions,
} from "@beff/aula-narration/node";

import type { FsCapability, LogCapability } from "./capabilities.ts";

/** The options of the CLI: the files in `models/`, and a line for each download. */
function options(capabilities: Capabilities<LogCapability>, fetch: Fetch, models: string): NarratorOptions {
  return {
    fetch,
    models,
    downloading: (file) => {
      capabilities.log.err(`Downloading ${file} of aula-voice`);
    },
  };
}

/** aula-voice on aula-tts, with its weight file in `models/`. */
export function createAulaVoice(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): Narrator {
  return aulaVoice(capabilities, options(capabilities, fetch, models));
}

/** aula-voice's weight file in `models/`: the first call downloads and makes it. */
export function aulaVoiceWeights(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): () => Promise<Uint8Array> {
  return () => aulaVoiceWeightFile(capabilities, options(capabilities, fetch, models));
}
