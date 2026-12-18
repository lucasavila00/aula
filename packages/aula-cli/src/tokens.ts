// The token path for `aula tokens`: the token ids of each model run of a text (`textTokens` of
// `aula-voice/node`: the engine's `tokenBatches`), with Kokoro v1.0's token table and the G2P of
// the language of the run, in the engine. It downloads nothing.

import type { Lexicon, NarrationCatalog, NarrationLanguage } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import type { TokenBatch, AssetsCapability, RunStorageCapability } from "aula-engine";
import { textTokens } from "aula-voice/node";
import { taggedLanguage, wrongArgument } from "aula-engine";

/** The token ids of each model run of a text in `language`, with the video lexicon `lexicon`
 * (an empty one for the training data): the G2P of the language, then Kokoro's token table. */
export function tokensFor(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  language: NarrationLanguage,
  lexicon: Lexicon,
): (text: string) => Promise<TokenBatch[]> {
  return textTokens(capabilities, lexicon, language);
}

/** The tags of the languages of `catalog`: the values of `--language`. */
const tags = (catalog: NarrationCatalog): string => catalog.languages.map((row) => row.tag).join(", ");

/** The language of `--language <tag>`, when the command line gives one: an argument error when the
 * tag is not a language of `catalog`. */
export function languageOption(
  catalog: NarrationCatalog,
  given: string | number | undefined | null,
): NarrationLanguage | undefined | null {
  if (given == null) return undefined;
  const language = taggedLanguage(catalog, String(given));
  if (language != null) return language;
  throw wrongArgument(`--language ${String(given)} must be one of ${tags(catalog)}`, "run `aula tokens --help`");
}

/** The language of `aula tokens` with no --video: `--language <tag>`, which it needs. No language is
 * the default. */
export function requiredLanguage(
  catalog: NarrationCatalog,
  language: NarrationLanguage | undefined | null,
): NarrationLanguage {
  if (language != null) return language;
  throw wrongArgument(
    `aula tokens needs --language <language> (${tags(catalog)}) or --video <id>`,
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
