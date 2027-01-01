// The catalogs of the texts of the player (#1459): one for each language. `aula-ui/ui-catalog` has the functions. The entry points
// pass the language in: the app from its page data, the build of the page for each catalog (the splash of the page has the
// text of each language). No host gives a string (#1943). catalog.test.ts checks that each catalog covers the English keys, with
// the same `{placeholders}`.

import { type CatalogStrings, stringsOf } from "aula-ui/ui-catalog";

import { ENGLISH_CATALOG } from "./en.ts";
import { SPANISH_CATALOG } from "./es.ts";
import { PORTUGUESE_CATALOG } from "./pt-BR.ts";

/** The shape of one catalog: the English catalog with every leaf widened to a string (a plural
 * leaf to `Plural`). */
export type UiCatalog = CatalogStrings<typeof ENGLISH_CATALOG>;

/** The catalog in one language, with the registered tag it resolved to. */
export interface UiStrings extends UiCatalog {
  language: string;
}

/** The registry: one catalog per language tag. To add a language, add its module and its entry. */
export const UI_CATALOGS: Readonly<Record<string, UiCatalog>> & { readonly en: UiCatalog } = {
  en: ENGLISH_CATALOG,
  "pt-BR": PORTUGUESE_CATALOG,
  es: SPANISH_CATALOG,
};

/** The strings of the app in the language `language` of its project. */
export const uiStrings = (language: string): UiStrings => stringsOf(UI_CATALOGS, language);
