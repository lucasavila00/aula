import { expect, test } from "vitest";

import { kit } from "./index.ts";

const loans = () => [kit.row("loans", 60.0, kit.ASSET)];
const deposits = () => [kit.row("deposits", 45.0, kit.LIAB)];

test("equity is derived", () => {
  const sheet = kit.BalanceSheet(loans(), deposits(), {});
  expect(sheet.equity()).toBe(15.0);
  const [bottom, top] = sheet.span("equity");
  expect(top - bottom).toBeCloseTo(15.0 * 0.045, 9);
  expect(sheet.problem()).toBeNull();
});

test("unbalanced columns are flagged", () => {
  const sheet = kit.BalanceSheet(loans(), deposits(), {});
  // Stage only the deposits: the equity cap stays hidden.
  sheet.block("equity").setOpacity(0.0);
  const problem = sheet.problem();
  expect(problem).toMatch(/^balance sheet is unbalanced/);
});

test("to grows new rows", () => {
  const sheet = kit.BalanceSheet([], [], {});
  const anims = sheet.to({ assets: loans() });
  // loans, equity and shortfall
  expect(anims.length).toBe(3);
  // a new row starts flat
  expect(sheet.block("loans").height).toBeLessThan(0.01);
});

test("withdraw detaches", () => {
  const sheet = kit.BalanceSheet(loans(), deposits(), {});
  const [gone, anims] = sheet.withdraw(["deposits"], { liabilities: [] }, [3.0, 0.0], []);
  expect(gone.submobjects.length).toBe(1);
  // the departure and the sheet's moves
  expect(anims.length).toBeGreaterThanOrEqual(3);
  expect(sheet.equity()).toBe(60.0);
});

test("wrong names fail with the allowed values", () => {
  const sheet = kit.BalanceSheet(loans(), deposits(), {});
  expect(() => sheet.block("lons")).toThrow(expect.objectContaining({ code: "E-KIT-UNKNOWN-BLOCK" }));
  expect(() => sheet.span("lons")).toThrow(expect.objectContaining({ code: "E-KIT-UNKNOWN-ROW" }));
  // @ts-expect-error -- a wrong side must fail at run time too
  expect(() => sheet.top("x")).toThrow(expect.objectContaining({ code: "E-KIT-SIDE" }));
  // @ts-expect-error -- a wrong style must fail at run time too
  expect(() => kit.rowStyled("loss", 5.0, kit.LOSS, "holes")).toThrow(
    expect.objectContaining({ code: "E-KIT-BLOCK-STYLE" }),
  );
});
