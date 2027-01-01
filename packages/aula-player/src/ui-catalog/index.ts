// The i18n library of the web app (#1459): a pure resolver and formatter over one catalog per
// language. It takes the language as a value and returns strings; it reads no DOM, navigator,
// window or process, so the entry points pass the language in (the app from its page data, the
// build of the page for each catalog: the splash of the page has the text of each language). No
// host gives a string (#1943). Adding a
// language is one catalog module (typed `UiCatalog`, beside en.ts) and one registry entry
// below — no other file changes, and no component branches on a language.
//
// Fallback, in the one place: the exact registered tag, then its base
// subtag (`en-US` -> `en`, `pt-BR` -> `pt` when only `pt` is registered), then English. Plural forms are picked with
// `Intl.PluralRules` of the resolved locale, passed explicitly, never the runtime default.
//
// The English catalog (en.ts) defines the key set: `UiCatalog` is its shape widened to
// strings, so a catalog missing a key does not typecheck, and catalog.test.ts checks the
// registry at runtime (every catalog covers the English keys, with the same `{placeholders}`).

import { ENGLISH_CATALOG } from "./en.ts";
import { SPANISH_CATALOG } from "./es.ts";
import { PORTUGUESE_CATALOG } from "./pt-BR.ts";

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

/** The shape of one catalog: the English catalog with every leaf widened to a string (a plural
 * leaf to `Plural`). */
export type UiCatalog = CatalogStrings<typeof ENGLISH_CATALOG>;

/** The catalog in one language, with the registered tag it resolved to. */
export interface UiStrings extends UiCatalog {
  language: string;
}

type CatalogStrings<T> = T extends string
  ? string
  : T extends { other: string }
    ? Plural
    : { [K in keyof T]: CatalogStrings<T[K]> };

/** The registry: one catalog per language tag. To add a language, add its module and its entry. */
export const UI_CATALOGS: Readonly<Record<string, UiCatalog>> = {
  en: ENGLISH_CATALOG,
  "pt-BR": PORTUGUESE_CATALOG,
  es: SPANISH_CATALOG,
};

/** The registered tag for `language`: the exact tag, then its base subtag, then `"en"`. An unregistered language resolves to English. */
function registeredTag(language: string): string {
  if (language in UI_CATALOGS) return language;
  const base = language.split("-")[0] ?? "";
  if (base in UI_CATALOGS) return base;
  // The resolver's terminal: a tag with no catalog shows the English reference catalog. This is
  // fallback mechanics, not an assumed page language — callers pass the declared tag, required.
  return "en";
}

/** The strings of the app in the language `language` of its project: its catalog (exact tag, then
 * base subtag, then English), with the registered tag it resolved to. */
export function uiStrings(language: string): UiStrings {
  const tag = registeredTag(language);
  const catalog = UI_CATALOGS[tag] ?? ENGLISH_CATALOG;
  return { ...catalog, language: tag };
}

/** `template` with each `{param}` filled from `params`, in the template's own word order. A
 * param the template names and the caller lacks is an error, never a silent hole. */
export function fill(template: string, params: Readonly<Record<string, string | number>>): string {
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
