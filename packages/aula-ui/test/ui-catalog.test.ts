import { expect, test } from "vitest";

import { fill, plural, stringsOf } from "../src/ui-catalog.ts";

test("the catalog of a language: the exact tag, then its base subtag, then English", () => {
  const catalogs = { en: { yes: "Yes" }, "pt-BR": { yes: "Sim" }, es: { yes: "Sí" } };
  expect(stringsOf(catalogs, "pt-BR")).toEqual({ language: "pt-BR", yes: "Sim" });
  expect(stringsOf(catalogs, "en-US")).toEqual({ language: "en", yes: "Yes" });
  expect(stringsOf(catalogs, "es-AR")).toEqual({ language: "es", yes: "Sí" });
  expect(stringsOf(catalogs, "de")).toEqual({ language: "en", yes: "Yes" });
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
