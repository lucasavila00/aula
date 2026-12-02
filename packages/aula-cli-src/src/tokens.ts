// The token path for `aula tokens`, with the effects of the CLI: the token ids of each model run
// of a text (`textTokens` of `@beff/aula-narration/node`). Only Kokoro v1.0's token table
// (`tokenizer.json`) is read: a download into `models/` on first use.

import type { Capabilities } from "@beff/diy";
import type { TokenBatch } from "@beff/aula-narration";
import { type Fetch, textTokens } from "@beff/aula-narration/node";

import type { FsCapability, LogCapability } from "./capabilities.ts";
import { Parsers } from "./parsers.ts";

/** The token ids of each model run of a text, on every machine. */
export function createTokens(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): Promise<(text: string) => Promise<TokenBatch[]>> {
  return textTokens(capabilities, {
    fetch,
    models,
    tokenizer: (json) => Parsers.KokoroTokenizer.parse(json),
    downloading: (file) => {
      capabilities.log.err(`Downloading ${file} of Kokoro v1.0`);
    },
  });
}
