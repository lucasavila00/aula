// The catalog of the tests of the page (test/fixtures/catalog.json) is the engine's catalog: the
// page reads it from the site list, and its tests run in happy-dom, with no engine. Run
// `pnpm vitest run packages/aula-player/test/catalog.test.ts -u` after a change of the voices.
import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";

import { expect, test } from "vitest";

import { getCatalogMemoized } from "aula-engine";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

test("the catalog of the tests of the page is the engine's catalog", async () => {
  const tested = await pageEngine();
  await using _run = await videoRun(tested);
  const catalog = await getCatalogMemoized(tested);
  const made = `${JSON.stringify(catalog, null, 2)}\n`;
  const kept = await readFile(new URL("./fixtures/catalog.json", import.meta.url), "utf8");
  // The test compares the data: the file can have another format.
  const same = isDeepStrictEqual(JSON.parse(kept), JSON.parse(made));
  await expect(same ? kept : made).toMatchFileSnapshot("./fixtures/catalog.json");
});
