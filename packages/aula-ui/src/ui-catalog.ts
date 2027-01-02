// The functions of the catalogs of texts: the player and the aula-cloud web app each have one catalog for each language. They take
// the language as a value and return texts, and read no DOM, navigator, window or process. Adding a language is one catalog
// (typed `CatalogStrings` of the English one) and its entry in the registry of each app: no component branches on a language.
//
// The language of a text is the exact registered tag, then its base subtag (`en-US` -> `en`), then English. The form of a
// plural comes from `Intl.PluralRules` of that language, never of the runtime.

/** The forms of a pluralized string, by CLDR plural category: `other` always, the rest as the
 * language needs them (English, Portuguese and Spanish: `one` and `other`). */
export interface Plural {
  zero?: string | null | undefined;
  one?: string | null | undefined;
  two?: string | null | undefined;
  few?: string | null | undefined;
  many?: string | null | undefined;
  other: string;
}

/** The shape of a catalog: the English one with every leaf widened to a string, so a catalog that lacks a text or a form
 * of a plural does not typecheck. A plural can have more forms than in English. */
export type CatalogStrings<T> = T extends string
  ? string
  : T extends { other: string }
    ? Plural & { [K in keyof T]: string }
    : { [K in keyof T]: CatalogStrings<T[K]> };

/** The catalog of `catalogs` for `language`, with the registered tag that it resolved to: the exact tag, then its base subtag, then
 * English. */
export function stringsOf<Catalog extends object>(
  catalogs: Readonly<Record<string, Catalog>> & { readonly en: Catalog },
  language: string,
): Catalog & { readonly language: string } {
  for (const tag of [language, language.split("-")[0] ?? ""]) {
    const catalog = Object.hasOwn(catalogs, tag) ? catalogs[tag] : null;
    if (catalog != null) return { ...catalog, language: tag };
  }
  return { ...catalogs.en, language: "en" };
}

/** The params of a text. A number is a name, such as the 3 of "Revision 3". The compiler refuses a number as `count`:
 * `countText` of `numbers.ts` writes it. */
type Params = Readonly<Record<string, string | number>> & { readonly count?: string | null | undefined };

/** `template` with each `{param}` filled from `params`, in the template's own word order. A
 * param the template names and the caller lacks is an error, never a silent hole. */
export function fill(template: string, params: Params): string {
  return template.replace(/\{(\w+)\}/g, (_found, key: string) => {
    const value = params[key];
    if (value == null) throw new Error(`missing {${key}} for "${template}"`);
    return String(value);
  });
}

/** The form of the pluralized string `forms` for `count` in `locale`, by `Intl.PluralRules`
 * (the locale passed explicitly, never the runtime default); a form the catalog lacks (its
 * language has no such category, or the translator gave none) falls back to `other`. */
export function plural(forms: Plural, count: number, locale: string): string {
  return forms[new Intl.PluralRules(locale).select(count)] ?? forms.other;
}
