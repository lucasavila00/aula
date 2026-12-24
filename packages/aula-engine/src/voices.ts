// The narration languages and the voices: one registry, in Rust (crates/aula-site/src/voices.rs,
// written by packages/dev-scripts/phonon-voices.ts), which the engine gives through WIT
// (`catalog`, `voice-files` and `run-notice` of the `site` interface). Its types come from the
// Rust types of the site list (crates/aula-site/src/site_list.rs).
// TypeScript has no table and no rule of its own: a command reads the catalog of the engine
// (`getCatalogMemoized`), and the page reads it from the site list. A voice id is
// `<family>/<speaker>`: `aula/<name>` (the model aula-voice) and `phonon/<name>`.

import type { Capabilities } from "@beff/diy";

import type { AssetsCapability } from "./files.ts";
import type { NarrationLanguage } from "./generated/interfaces/aula-engine-types.js";
import type { LanguageInfo, NarrationCatalog, Voice } from "./generated/site.ts";
import { getEngineMemoized } from "./load.ts";
import type { RunStorageCapability } from "./run-storage.ts";

/** The catalog of the engine of the run. */
export async function getCatalogMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
): Promise<NarrationCatalog> {
  return (await getEngineMemoized(capabilities)).catalog;
}

/** The voice `id` of `catalog`. An id that is not in it is a bug: the engine checks each id that
 * a person gives (`runVoice` of `Site`). */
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
