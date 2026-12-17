import { expect, test } from "vitest";

import { kit } from "../index.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

const loans = () => [kit.row("loans", 60.0, kit.ASSET)];
const deposits = () => [kit.row("deposits", 45.0, kit.LIAB)];

test("equity is derived", async () => {
  await using run = await videoRun(await nodeEngine());
  const sheet = kit.BalanceSheet(loans(), deposits());
  expect(sheet.equity()).toBe(15.0);
  const [bottom, top] = sheet.span("equity");
  expect(top - bottom).toBeCloseTo(15.0 * 0.045, 9);
  expect(sheet.problem()).toBeNull();
});

test("unbalanced columns are flagged", async () => {
  await using run = await videoRun(await nodeEngine());
  const sheet = kit.BalanceSheet(loans(), deposits());
  // Stage only the deposits: the equity cap stays hidden.
  sheet.block("equity").setOpacity(0.0);
  const problem = sheet.problem();
  expect(problem).toMatch(/^balance sheet is unbalanced/);
});

test("to grows new rows", async () => {
  await using run = await videoRun(await nodeEngine());
  const sheet = kit.BalanceSheet([], []);
  const anims = sheet.to({ assets: loans() });
  // loans, equity and shortfall
  expect(anims.length).toBe(3);
  // a new row starts flat
  expect(sheet.block("loans").height).toBeLessThan(0.01);
});

test("withdraw detaches", async () => {
  await using run = await videoRun(await nodeEngine());
  const sheet = kit.BalanceSheet(loans(), deposits());
  const [gone, anims] = sheet.withdraw(["deposits"], { liabilities: [] }, [3.0, 0.0], []);
  expect(gone.submobjects.length).toBe(1);
  // the departure and the sheet's moves
  expect(anims.length).toBeGreaterThanOrEqual(3);
  expect(sheet.equity()).toBe(60.0);
});

test("a wrong row or block name fails with the names", async () => {
  await using run = await videoRun(await nodeEngine());
  const sheet = kit.BalanceSheet(loans(), deposits());
  expect(() => sheet.block("lons")).toThrow(/no block "lons"/);
  expect(() => sheet.span("lons")).toThrow(/no row "lons"/);
});
