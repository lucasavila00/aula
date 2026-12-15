// The i18n library of the web app (#1459): a pure resolver and formatter over one catalog per
// language. It takes the language as a value and returns strings; it reads no DOM, navigator,
// window or process, so the entry points pass the language of the root's `aula.json` in (the
// app from its hosts element, `aula site`/`aula web` from the resolved root) and the same
// entry point serves the browser app and the Node-side splash and page generation. Adding a
// language is one catalog module (typed `UiCatalog`, beside en.ts) and one registry entry
// below — no other file changes, and no component branches on a language.
//
// Fallback, in the one place: the exact registered tag (case-insensitive), then its base
// subtag (`en-US` -> `en`, `pt-BR` -> `pt` when only `pt` is registered), then English; a
// catalog is merged over the English one leaf by leaf, so a key (or a plural form) a catalog
// lacks shows the English text, never a blank or a raw key. Plural forms are picked with
// `Intl.PluralRules` of the resolved locale, passed explicitly, never the runtime default.
//
// The English catalog (en.ts) defines the key set: `UiCatalog` is its shape widened to
// strings, so a catalog missing a key does not typecheck, and catalog.test.ts checks the
// registry at runtime (every catalog covers the English keys, with the same `{placeholders}`).

import { ENGLISH_CATALOG } from "./en.ts";
import { SPANISH_CATALOG } from "./es-419.ts";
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

/** A catalog, possibly partial (the merge below, and tests of it). */
export type PartialCatalog = {
  [K in keyof UiCatalog]?: UiCatalog[K] extends Plural
    ? Partial<Plural>
    : UiCatalog[K] extends string
      ? string
      : PartialCatalogOf<UiCatalog[K]>;
};

type PartialCatalogOf<T> = {
  [K in keyof T]?: T[K] extends Plural ? Partial<Plural> : T[K] extends string ? string : PartialCatalogOf<T[K]>;
};

/** The registry: one catalog per language tag. To add a language, add its module and its entry. */
export const UI_CATALOGS: Readonly<Record<string, UiCatalog>> = {
  en: ENGLISH_CATALOG,
  "pt-BR": PORTUGUESE_CATALOG,
  "es-419": SPANISH_CATALOG,
};

/** The registered tag for `language`: the exact tag, then its base subtag, then `"en"` (both
 * case-insensitive). An unregistered language resolves to English. */
function registeredTag(language: string): string {
  const tags = Object.keys(UI_CATALOGS);
  const find = (tag: string): string | undefined | null =>
    tags.find((known) => known.toLowerCase() === tag.toLowerCase());
  const exact = find(language);
  if (exact != null) return exact;
  const base = find(language.split("-")[0] ?? "");
  if (base != null) return base;
  // The resolver's terminal: a tag with no catalog shows the English reference catalog. This is
  // fallback mechanics, not an assumed page language — callers pass the declared tag, required.
  return "en";
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value != null && !Array.isArray(value);

/** `override` merged over `base`, leaf by leaf: a leaf (or plural form) the override lacks
 * keeps the base (English) text. */
export function mergeCatalog(base: UiCatalog, override: PartialCatalog): UiCatalog {
  const merged = mergeRecords(base, override);
  if (!isCatalog(merged)) throw new Error("the merged catalog does not cover the English catalog");
  return merged;
}

/** True when `value` has every leaf of the English catalog, with the right kind. */
function isCatalog(value: unknown): value is UiCatalog {
  return covers(value, ENGLISH_CATALOG);
}

const covers = (value: unknown, template: unknown): boolean => {
  if (typeof template === "string") return typeof value === "string";
  if (!isRecord(value) || !isRecord(template)) return false;
  return Object.entries(template).every(([key, leaf]) => covers(value[key], leaf));
};

const mergeRecords = (base: Record<string, unknown>, override: Record<string, unknown>): Record<string, unknown> => {
  const merged: Record<string, unknown> = {};
  for (const [key, baseValue] of Object.entries(base)) {
    const over = override[key];
    merged[key] =
      isRecord(baseValue) && isRecord(over) ? mergeRecords(baseValue, over) : over != null ? over : baseValue;
  }
  return merged;
};

/** The strings of the app in the language `language` of its root: its catalog (exact tag, then
 * base subtag, then English), merged over English, with the registered tag it resolved to. */
export function uiStrings(language: string): UiStrings {
  const tag = registeredTag(language);
  const catalog = UI_CATALOGS[tag] ?? ENGLISH_CATALOG;
  return { ...mergeCatalog(ENGLISH_CATALOG, catalog), language: tag };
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
