// The catalogs of the texts of the player and of the web app of aula-cloud: what their type does not check.
import { UI_CATALOGS } from "@beff/aula-player/ui-catalog";
import { CLOUD_CATALOGS } from "aula-cloud-client/ui-catalog";
import { expect, test } from "vitest";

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

test.each([
  ["the player", UI_CATALOGS],
  ["the web app", CLOUD_CATALOGS],
])("each catalog of %s covers the English keys, with the same placeholders, and no text is empty", (_app, catalogs) => {
  const english = leaves(catalogs.en, "");
  for (const catalog of Object.values(catalogs)) {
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
