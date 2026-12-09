// The token path for `aula tokens`: the token ids of each model run of a text (`textTokens` of
// `@beff/aula-narration/node`), with Kokoro v1.0's token table (in the code) and misaki (in the
// engine). It downloads nothing.

import type { Lexicon } from "@beff/aula";
import type { TokenBatch } from "@beff/aula-narration";
import { textTokens } from "@beff/aula-narration/node";

/** The token ids of each model run of a text, on every machine, with the video lexicon
 * `lexicon` (none for the training data). */
export function createTokens(lexicon: Lexicon = {}): (text: string) => Promise<TokenBatch[]> {
  return textTokens(lexicon);
}
