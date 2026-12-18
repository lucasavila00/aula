// The narration languages and the voices: one registry, in Rust (crates/aula-site/src/voices.rs,
// written by packages/dev-scripts/phonon-voices.ts), which the engine gives through WIT
// (`catalog`, `voice-files` and `run-voice` of the `site` interface). Its types are the WIT types.
// TypeScript has no table and no rule of its own: Node reads the catalog of the engine
// (`getCatalogMemoized`), and the page reads it from the site bundle. A voice id is
// `<provider>/<voice>`: `aula/aula` (the model aula-voice) and `phonon/<name>`.

import type { Capabilities } from "@beff/diy";

import type { NarrationLanguage } from "./generated/interfaces/aula-engine-types.js";
import type { LanguageInfo, NarrationCatalog, Voice } from "./generated/interfaces/aula-engine-site.js";
import type { AssetsCapability } from "./files.ts";
import { getEngineMemoized } from "./load.ts";
import { once, type RunStorageCapability } from "./run-storage.ts";

/** The narrator of `m.theme`: the voice of a run that gives none, when no part of the theme
 * gives a narrator. */
export const DEFAULT_VOICE = "aula/aula";

/** The catalog of the engine of the run: read one time. */
export function getCatalogMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
): Promise<NarrationCatalog> {
  return once(capabilities, "catalog", async () => (await getEngineMemoized(capabilities)).site.catalog());
}

/** The voice `id` of `catalog`. An id that is not in it is a bug: the engine checks each id that
 * a person gives (`run-voice`). */
export function catalogVoice(catalog: NarrationCatalog, id: string): Voice {
  const found = catalog.voices.find((voice) => voice.id === id);
  if (found == null) throw new Error(`the catalog has no voice ${id}`);
  return found;
}

/** The row of `language` in `catalog`. */
export function catalogLanguage(catalog: NarrationCatalog, language: NarrationLanguage): LanguageInfo {
  const found = catalog.languages.find((row) => row.language === language);
  if (found == null) throw new Error(`the catalog has no language ${language}`);
  return found;
}

/** The language whose tag (the `language` of `aula.json`) is `tag`, or undefined for a tag that
 * `catalog` does not have. */
export const taggedLanguage = (catalog: NarrationCatalog, tag: string): NarrationLanguage | undefined | null =>
  catalog.languages.find((row) => row.tag === tag)?.language;

/** True when `voice` is non-commercial: the license of its model forbids commercial use. */
export const nonCommercial = (voice: Voice): boolean => voice.license === "CC-BY-NC-4.0";

/** The notice of a video that a non-commercial voice speaks. aula adds it to the notice
 * of the video (`theme.picture.notice`); no theme field removes it. */
export const VOICE_NOTICE = "Voice: Phonon 40M by Gradium (CC BY-NC 4.0). Not for commercial use.";
