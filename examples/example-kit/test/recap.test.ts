import { expect, test } from "vitest";
import { m, videoRun } from "@beff/aula";

import { kit } from "../index.ts";
import { nodeEngine } from "@beff/aula/node";

test("three panels at most", async () => {
  await using run = await videoRun(await nodeEngine());
  const [a, b, c] = [
    m.Rectangle({ width: 1.0, height: 1.0 }),
    m.Rectangle({ width: 2.0, height: 1.0 }),
    m.Rectangle({ width: 1.0, height: 1.0 }),
  ];
  expect(kit.recap([a, b, c]).length).toBe(3);
  expect(kit.recap([a, b, c], { columns: [2, 1] }).length).toBe(3);
  expect(() => kit.recap([a, b, c, m.Rectangle({ width: 1.0, height: 1.0 })])).toThrow(/too small to read/);
  expect(() => kit.recap([a, b], { columns: [2, 1] })).toThrow(/must add up/);
});

test("a sheet follows its recap panel", async () => {
  await using run = await videoRun(await nodeEngine());
  const sheet = kit.BalanceSheet([kit.row("loans", 60, kit.ASSET)], [kit.row("deposits", 40, kit.LIAB)]);
  kit.placeRecap([sheet]);
  const loans = sheet.block("loans").submobjects[0];
  expect(sheet.top("a")).toBeCloseTo(loans.top(), 6);
  expect(sheet.x("a")).toBeCloseTo(loans.getX(), 6);
  expect(sheet.span("loans")[0]).toBeCloseTo(loans.bottom(), 6);
});
