import { expect, test } from "vitest";

import { ASSET, BalanceSheet, LIAB, LOSS, row, rowStyled } from "./index.ts";

const loans = () => [row("loans", 60.0, ASSET)];
const deposits = () => [row("deposits", 45.0, LIAB)];

test("equity is derived", () => {
  const sheet = BalanceSheet(loans(), deposits(), {});
  expect(sheet.equity()).toBe(15.0);
  const [bottom, top] = sheet.span("equity");
  expect(top - bottom).toBeCloseTo(15.0 * 0.045, 9);
  expect(sheet.problem()).toBeNull();
});

test("unbalanced columns are flagged", () => {
  const sheet = BalanceSheet(loans(), deposits(), {});
  // Stage only the deposits: the equity cap stays hidden.
  sheet.block("equity").setOpacity(0.0);
  const problem = sheet.problem();
  expect(problem).toMatch(/^balance sheet is unbalanced/);
});

test("to grows new rows", () => {
  const sheet = BalanceSheet([], [], {});
  const anims = sheet.to({ assets: loans() });
  // loans, equity and shortfall
  expect(anims.length).toBe(3);
  // a new row starts flat
  expect(sheet.block("loans").height).toBeLessThan(0.01);
});

test("withdraw detaches", () => {
  const sheet = BalanceSheet(loans(), deposits(), {});
  const [gone, anims] = sheet.withdraw(["deposits"], { liabilities: [] }, [3.0, 0.0], []);
  expect(gone.submobjects.length).toBe(1);
  // the departure and the sheet's moves
  expect(anims.length).toBeGreaterThanOrEqual(3);
  expect(sheet.equity()).toBe(60.0);
});

test("wrong names fail with the allowed values", () => {
  const sheet = BalanceSheet(loans(), deposits(), {});
  expect(() => sheet.block("lons")).toThrow(expect.objectContaining({ code: "E-KIT-UNKNOWN-BLOCK" }));
  expect(() => sheet.span("lons")).toThrow(expect.objectContaining({ code: "E-KIT-UNKNOWN-ROW" }));
  // @ts-expect-error -- a wrong side must fail at run time too
  expect(() => sheet.top("x")).toThrow(expect.objectContaining({ code: "E-KIT-SIDE" }));
  // @ts-expect-error -- a wrong style must fail at run time too
  expect(() => rowStyled("loss", 5.0, LOSS, "holes")).toThrow(expect.objectContaining({ code: "E-KIT-BLOCK-STYLE" }));
});
