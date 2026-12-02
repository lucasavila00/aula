// aula-voice for the CLI: the narrator of `@beff/aula-narration/node` (aula's engine, aula-tts, the
// model of the browser too), with the effects of the CLI: the files, the download, and the line
// that names a download.

import type { Capabilities } from "@beff/diy";
import type { Narrator } from "@beff/aula-narration";
import { createAulaVoice as aulaVoice, type Fetch } from "@beff/aula-narration/node";

import type { FsCapability, LogCapability } from "./capabilities.ts";

/** aula-voice on aula-tts, with its weight file in `models/`. */
export function createAulaVoice(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): Narrator {
  return aulaVoice(capabilities, {
    fetch,
    models,
    downloading: (file) => {
      capabilities.log.err(`Downloading ${file} of aula-voice`);
    },
  });
}
