// The Vite plugin of a kit's Vitest (`@beff/aula/node`, #1127): this repository's
// vitest.config.ts gives `aulaFiles()`, as a kit's config does, so the import below goes through it.
import { expect, test } from "vitest";

import { videoRun } from "../src/index.ts";
import { aulaFiles, nodeEngine } from "../src/node.ts";

test("the plugin makes the module of each file that aula loads, and leaves every other module", async () => {
  await using _run = await videoRun(await nodeEngine());
  const plugin = aulaFiles();
  expect(plugin.load("/kit/brand/logo.svg?import")).toContain('file: "/kit/brand/logo.svg"');
  expect(plugin.load("/kit/fonts/Mono.TTF")).toContain('file: "/kit/fonts/Mono.TTF"');
  expect(plugin.load("/kit/card.ts")).toBeNull();
  expect(plugin.load("/kit/notes.txt")).toBeNull();
});
