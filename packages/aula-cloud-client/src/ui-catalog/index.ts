// The catalogs of the texts of the web app: one for each language. `aula-ui/ui-catalog` has the functions. A page makes its strings
// from the language of its data, and gives them down in the prop `strings`. The words are those of the catalogs of the player
// (packages/aula-player/src/ui-catalog/).
import { type CatalogStrings, fill, plural, type Plural, stringsOf } from "aula-ui/ui-catalog";
import type { NarrationLanguage } from "aula-contract";

import { ENGLISH_CATALOG } from "./en.ts";
import { SPANISH_CATALOG } from "./es.ts";
import { PORTUGUESE_CATALOG } from "./pt-BR.ts";

/** The shape of one catalog. */
export type CloudCatalog = CatalogStrings<typeof ENGLISH_CATALOG>;

/** The texts of a page, with their language. */
export type CloudStrings = CloudCatalog & { readonly language: string };

export const CLOUD_CATALOGS: Readonly<Record<NarrationLanguage, CloudCatalog>> = {
  en: ENGLISH_CATALOG,
  "pt-BR": PORTUGUESE_CATALOG,
  es: SPANISH_CATALOG,
};

/** The texts of a page in `language`. */
export const cloudStrings = (language: NarrationLanguage): CloudStrings => stringsOf(CLOUD_CATALOGS, language);

/** `forms` for `count`, with the number as the language writes it. */
export const counted = (forms: Plural, count: number, { language }: Pick<CloudStrings, "language">): string =>
  fill(plural(forms, count, language), { count: count.toLocaleString(language) });
