// The token path for `aula tokens`: the token ids of each model run of a text (`textTokens` of
// `aula-voice/node`: the engine's `tokenBatches`), with Kokoro v1.0's token table and the G2P of
// the language of the run, in the engine. It downloads nothing.

import type { Lexicon, NarrationLanguage } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import type { TokenBatch } from "aula-engine";
import type { EngineCapability } from "aula-engine/capability";
import { textTokens } from "aula-voice/node";
import { isNarrationLanguage, NARRATION_LANGUAGES, wrongArgument } from "aula-engine";

/** The token ids of each model run of a text in `language`, with the video lexicon `lexicon`
 * (an empty one for the training data): the G2P of the language, then Kokoro's token table. */
export function tokensFor(
  capabilities: Capabilities<EngineCapability>,
  language: NarrationLanguage,
  lexicon: Lexicon,
): (text: string) => Promise<TokenBatch[]> {
  return textTokens(capabilities, lexicon, language);
}

/** The language of `aula tokens` with no --video: `--language <tag>`, which it needs. No language is
 * the default. */
export function requiredLanguage(language: string | number | undefined | null): NarrationLanguage {
  if (isNarrationLanguage(language)) return language;
  throw wrongArgument(
    `aula tokens needs --language <language> (${Object.keys(NARRATION_LANGUAGES).join(", ")}) or --video <id>`,
    "run `aula tokens --help`",
  );
}

/** `--language <tag>` reads no video: `--video` with that flag is an argument error, for every tag
 * the flag takes. The message names the tag as given. */
export function refuseLanguageVideo(
  video: string | number | undefined | null,
  language: string | number | undefined | null,
): void {
  if (language != null && video != null)
    throw wrongArgument(`aula tokens --language ${String(language)} takes no --video`, "run `aula tokens --help`");
}
