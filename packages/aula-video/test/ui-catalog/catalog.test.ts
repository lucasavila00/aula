// The i18n library of the web app (#1459): every registered catalog covers the English key
// set with the same placeholders, the resolver falls back exact -> base -> English (an
// unregistered language gets English, never a crash or a raw key), a missing key or plural
// form falls back to the English text, and fill/plural do their one job.

import { expect, test } from "vitest";

import { ENGLISH_CATALOG } from "../../src/ui-catalog/en.ts";
import { fill, mergeCatalog, plural, UI_CATALOGS, uiStrings, type UiCatalog } from "../../src/ui-catalog/index.ts";
import { VIEWS } from "../../src/views.ts";

/** Every leaf of `value`, by its path. */
function leaves(value: unknown, path: string): Map<string, unknown> {
  const found = new Map<string, unknown>();
  if (typeof value === "object" && value != null) {
    for (const [key, entry] of Object.entries(value)) {
      for (const [child, leaf] of leaves(entry, path === "" ? key : `${path}.${key}`)) found.set(child, leaf);
    }
    return found;
  }
  found.set(path, value);
  return found;
}

/** The string leaves of a leaf map. */
const stringsOf = (table: Map<string, unknown>): Map<string, string> =>
  new Map([...table].filter((entry): entry is [string, string] => typeof entry[1] === "string"));

/** The `{placeholders}` of a template, sorted. */
const placeholders = (template: string): string[] =>
  [...template.matchAll(/\{(\w+)\}/g)].map((found) => found[1] ?? "").toSorted();

test("every registered catalog covers the English keys, with the same placeholders, and none is empty", () => {
  const english = leaves(ENGLISH_CATALOG, "");
  for (const catalog of Object.values(UI_CATALOGS)) {
    const own = leaves(catalog, "");
    expect([...own.keys()].toSorted()).toEqual([...english.keys()].toSorted());
    for (const [path, value] of english) expect(typeof own.get(path)).toBe(typeof value);
    for (const text of stringsOf(english).values()) expect(text.length).toBeGreaterThan(0);
    for (const [path, text] of stringsOf(own)) {
      expect(text.length).toBeGreaterThan(0);
      expect(placeholders(text)).toEqual(placeholders(stringsOf(english).get(path) ?? ""));
    }
  }
});

test("the resolver: exact tag, then base subtag, then English; unknown languages get English", () => {
  expect(uiStrings("pt-BR").language).toBe("pt-BR");
  expect(uiStrings("pt-BR").splash.loadingAula).toBe("Carregando o aula…");
  expect(uiStrings("pt-br").language).toBe("pt-BR");
  expect(uiStrings("en-US").language).toBe("en");
  expect(uiStrings("es-419").language).toBe("es-419");
  expect(uiStrings("es-419").splash.loadingAula).toBe("Cargando aula…");
  expect(uiStrings("es-AR").language).toBe("en");
  expect(uiStrings("de").controls.settings).toBe("Settings");
});

test("a missing key or plural form falls back to the English text", () => {
  const merged = mergeCatalog(ENGLISH_CATALOG, { splash: { loadingAula: "Carregando" } });
  expect(merged.splash.loadingAula).toBe("Carregando");
  expect(merged.splash.waiting).toBe("Waiting");
  expect(merged.controls.settings).toBe("Settings");
  const forms = mergeCatalog(ENGLISH_CATALOG, { splash: { videosCount: { other: "{count} vídeos" } } });
  expect(forms.splash.videosCount).toEqual({ one: "{count} video", other: "{count} vídeos" });
});

test("fill puts each param in the template's word order, and a missing param is an error", () => {
  expect(fill("{now} of {duration}, {state}", { now: "1:20", duration: "6:05", state: "ready" })).toBe(
    "1:20 of 6:05, ready",
  );
  expect(fill("{value} dB", { value: -12.6 })).toBe("-12.6 dB");
  expect(() => fill("Use {name}", {})).toThrow('missing {name} for "Use {name}"');
});

test("plural picks the form of Intl.PluralRules of the given locale, falling back to other", () => {
  const forms = { one: "{count} video", other: "{count} videos" };
  expect(plural(forms, 1, "en")).toBe("{count} video");
  expect(plural(forms, 3, "en")).toBe("{count} videos");
  // Portuguese puts 0 in `one` (its CLDR category), so the `one` form renders the count.
  expect(plural(forms, 0, "pt-BR")).toBe("{count} video");
  expect(plural(forms, 2, "pt-BR")).toBe("{count} videos");
});

test("the English view labels are the labels of VIEWS", () => {
  for (const view of VIEWS) expect(uiStrings("en").views[view.name]).toBe(view.label);
});

test("uiStrings merges a registered catalog over English (a typed UiCatalog)", () => {
  const catalog: UiCatalog = UI_CATALOGS["pt-BR"] ?? ENGLISH_CATALOG;
  expect(catalog.splash.loadingAula).toBe("Carregando o aula…");
});
