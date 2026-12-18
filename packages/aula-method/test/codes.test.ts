// Stable codes of the method's paragraph findings (#640 item 4).
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";
import { videoRun } from "@beff/aula";

import { rules } from "../src/index.ts";
import { nodeEngine } from "@beff/aula/node";

test("RULES.md tags each rule of the method with its code", async () => {
  await using run = await videoRun(await nodeEngine());
  const text = readFileSync(new URL("../RULES.md", import.meta.url), "utf8");
  expect(rules.map((rule) => rule.id).filter((id) => !text.includes(`\`${id}\``))).toEqual([]);
});
