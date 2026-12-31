// Stable codes of the method's paragraph findings (#640 item 4).
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";
import { videoRun } from "@beff/aula/commands";

import { rules } from "../src/rules/index.ts";
import { pageEngine } from "aula-engine/test";

test("RULES.md tags each rule of the method with its code", async () => {
  await using _run = await videoRun(await pageEngine());
  const text = readFileSync(new URL("../RULES.md", import.meta.url), "utf8");
  expect(Object.keys(rules).filter((id) => !text.includes(`\`${id}\``))).toEqual([]);
});
