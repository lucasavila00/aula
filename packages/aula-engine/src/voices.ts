// The narration languages and the voices: one registry, in Rust (crates/aula-site/src/voices.rs), which
// the engine gives through WIT (`catalog` and `voice-files` of the `site` interface). Its types come from the
// Rust types of the site list (crates/aula-site/src/site_list.rs).
// TypeScript has no table and no rule of its own: a command reads the catalog of the engine
// (`getCatalogMemoized`, run-engine.ts), and the page reads it from the site list. A voice with files
// is a live voice: the engine speaks it. A voice with none is of the speech server of an aula-cloud install.

import type { LanguageInfo, NarrationCatalog, NarrationLanguage, Voice } from "./generated/site.ts";

/** The voice `id` of `catalog`. An id that is not in it is a bug: the engine checks each id that
 * a person gives (`checkNarrator` of @beff/aula). */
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
