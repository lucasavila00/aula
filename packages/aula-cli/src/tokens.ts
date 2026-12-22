// The token path for `aula tokens`: the token ids of each model run of a text (`textTokens` of
// `aula-voice/program`: the engine's `tokenBatches`), with Kokoro v1.0's token table and the G2P of
// the language of the run, in the engine. It downloads nothing. The rules of the `--language`
// and `--video` options are the engine's (`tokens-language`).

import type { Lexicon, NarrationLanguage } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import type { TokenBatch, AssetsCapability, RunStorageCapability } from "aula-engine";
import { textTokens } from "aula-voice/program";

/** The token ids of each model run of a text in `language`, with the video lexicon `lexicon`
 * (an empty one for the training data): the G2P of the language, then Kokoro's token table. */
export function tokensFor(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  language: NarrationLanguage,
  lexicon: Lexicon,
): (text: string) => Promise<TokenBatch[]> {
  return textTokens(capabilities, lexicon, language);
}
