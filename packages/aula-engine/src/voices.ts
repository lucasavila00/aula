// The narration languages and the voices: one registry, in Rust (crates/aula-site/src/voices.rs), which
// the engine gives through WIT (`catalog` of the `site` interface). Its types come from the
// Rust types of the site list (crates/aula-site/src/site_list.rs).
// TypeScript has no table and no rule of its own: a command reads the catalog of the engine
// (`getCatalogMemoized`, run-engine.ts), and the page reads it from the site list. The
// voices are those of aula: a speech server has the list of its own voices (docs/contracts/speech-server.md).

import type { LanguageInfo, NarrationCatalog, NarrationLanguage, Voice } from "./generated/site.ts";

/** The voice of aula `id` of `catalog`. An id that is not in it is a bug. */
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
