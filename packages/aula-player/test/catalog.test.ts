// The catalog of the tests of the page (test/fixtures/catalog.json) is the engine's catalog: the
// page reads it from the site list, and its tests run in happy-dom, with no Node engine. Run
// `pnpm vitest run packages/aula-player/test/catalog.test.ts -u` after a change of the voices.
import { expect, test } from "vitest";

import { getCatalogMemoized } from "aula-engine";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

test("the catalog of the tests of the page is the engine's catalog", async () => {
  const tested = await pageEngine();
  await using _run = await videoRun(tested);
  const catalog = await getCatalogMemoized(tested);
  await expect(`${JSON.stringify(catalog, null, 2)}\n`).toMatchFileSnapshot("./fixtures/catalog.json");
});
