// The token path for `aula tokens`: the token ids of each model run of a text (`textTokens` of
// `@beff/aula-narration/node`), with Kokoro v1.0's token table (in the code) and misaki (in the
// engine). It downloads nothing.

import type { Lexicon } from "@beff/aula";
import {
  KOKORO_VOCAB,
  portuguesePhonemizer,
  spanishPhonemizer,
  tokenBatches,
  type TokenBatch,
} from "@beff/aula-narration";
import { textTokens } from "@beff/aula-narration/node";
import { wrongArgument } from "@beff/aula-video";

/** The token ids of each model run of a text, on every machine, with the video lexicon
 * `lexicon` (none for the training data). */
export function createTokens(lexicon: Lexicon = {}): (text: string) => Promise<TokenBatch[]> {
  return textTokens(lexicon, "en");
}

/** Kokoro batches for Brazilian Portuguese: the video lexicon and aula's Portuguese rules, then
 * `EspeakG2P("pt-br")` in the engine, then the same token table as English. `--language pt-BR`
 * takes no folder and so no lexicon; a pt-BR folder gives its lexicon (#1429). */
export function portugueseTokens(lexicon: Lexicon = {}): (text: string) => Promise<TokenBatch[]> {
  const phonemize = portuguesePhonemizer(new Set(KOKORO_VOCAB.keys()), lexicon);
  return (text) => tokenBatches(KOKORO_VOCAB, phonemize, text);
}

/** Kokoro batches for Spanish: the video lexicon and aula's Spanish rules, then
 * `EspeakG2P("es-419")` in the engine, then the same token table as English. `--language es-419`
 * takes no folder and so no lexicon; an es-419 folder gives its lexicon (#1418). */
export function spanishTokens(lexicon: Lexicon = {}): (text: string) => Promise<TokenBatch[]> {
  const phonemize = spanishPhonemizer(new Set(KOKORO_VOCAB.keys()), lexicon);
  return (text) => tokenBatches(KOKORO_VOCAB, phonemize, text);
}

/** `--language pt-BR` reads no video. A folder with that flag is an argument error. */
export function refusePortugueseFolder(
  folder: string | undefined | null,
  language: string | number | undefined | null,
): void {
  if (language === "pt-BR" && folder != null)
    throw wrongArgument("aula tokens --language pt-BR takes no folder", "run `aula tokens --help`");
}

/** `--language es-419` reads no video. A folder with that flag is an argument error. */
export function refuseSpanishFolder(
  folder: string | undefined | null,
  language: string | number | undefined | null,
): void {
  if (language === "es-419" && folder != null)
    throw wrongArgument("aula tokens --language es-419 takes no folder", "run `aula tokens --help`");
}
