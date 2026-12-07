// aula-voice for the CLI: the narrator of `@beff/aula-narration/node` (aula's engine, aula-tts, the
// model of the browser too) and its weight file, with the effects of the CLI: the files, the
// download, and the line that names a download.

import type { Capabilities } from "@beff/diy";
import type { StemFile } from "@beff/aula-narration";
import {
  type AulaVoice,
  aulaVoice,
  aulaVoiceWeightFile,
  type Fetch,
  type AulaVoiceOptions,
  musicStemFiles,
  musicStems,
} from "@beff/aula-narration/node";

import type { FsCapability, LogCapability } from "./capabilities.ts";

/** The options of the CLI: the files in `models/`, and a line for each download of `what`. */
function options(
  capabilities: Capabilities<LogCapability>,
  fetch: Fetch,
  models: string,
  what = "aula-voice",
): AulaVoiceOptions {
  return {
    fetch,
    models,
    downloading: (file) => {
      capabilities.log.err(`Downloading ${file} of ${what}`);
    },
  };
}

/** aula-voice on aula-tts, with its weight file in `models/`. */
export function createAulaVoice(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): AulaVoice {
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

/** The samples of stem files of the music library, in `models/`: the first call downloads them. */
export function musicStemSamples(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): (files: readonly StemFile[]) => Promise<Int16Array[]> {
  return (files) => musicStems(capabilities, options(capabilities, fetch, models, "aula-ost"), files);
}

/** The bytes of stem files of the music library, in `models/`: the first call downloads them.
 * `aula web` serves them to its page, and `aula site` writes them beside the page. */
export function musicStemBytes(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): (files: readonly StemFile[]) => Promise<Uint8Array[]> {
  return (files) => musicStemFiles(capabilities, options(capabilities, fetch, models, "aula-ost"), files);
}
