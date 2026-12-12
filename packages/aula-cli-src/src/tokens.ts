// The token path for `aula tokens`: the token ids of each model run of a text (`textTokens` of
// `@beff/aula-narration/node`), with Kokoro v1.0's token table (in the code) and misaki (in the
// engine). It downloads nothing.

import type { Lexicon } from "@beff/aula";
import { KOKORO_VOCAB, mapEspeakG2p, prepareEspeakText, tokenBatches, type TokenBatch } from "@beff/aula-narration";
import { textTokens } from "@beff/aula-narration/node";
import { wrongArgument } from "@beff/aula-video";

/** The token ids of each model run of a text, on every machine, with the video lexicon
 * `lexicon` (none for the training data). */
export function createTokens(lexicon: Lexicon = {}): (text: string) => Promise<TokenBatch[]> {
  return textTokens(lexicon);
}

/** Kokoro batches for Brazilian Portuguese. `raw` is one eSpeak NG `pt-br` line, before the
 * tie map of misaki 0.9.4 `EspeakG2P`. There is no lexicon: the flag takes no folder. */
export function portugueseTokens(raw: (text: string) => Promise<string>): (text: string) => Promise<TokenBatch[]> {
  const phonemize = (text: string) => raw(prepareEspeakText(text)).then(mapEspeakG2p);
  return (text) => tokenBatches(KOKORO_VOCAB, phonemize, text);
}

/** `--language pt-BR` reads no video. A folder with that flag is an argument error. */
export function refusePortugueseFolder(folder: string | undefined, language: string | number | undefined): void {
  if (language === "pt-BR" && folder !== undefined)
    throw wrongArgument("aula tokens --language pt-BR takes no folder", "run `aula tokens --help`");
}
