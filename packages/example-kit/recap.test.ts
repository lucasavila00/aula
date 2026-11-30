import { expect, test } from "vitest";
import { m } from "@beff/lonim";

import { kit } from "./index.ts";

test("three panels at most", () => {
  const [a, b, c] = [
    m.Rectangle({ width: 1.0, height: 1.0 }),
    m.Rectangle({ width: 2.0, height: 1.0 }),
    m.Rectangle({ width: 1.0, height: 1.0 }),
  ];
  expect(kit.recap([a, b, c], {}).length).toBe(3);
  expect(kit.recap([a, b, c], { columns: [2, 1] }).length).toBe(3);
  expect(() => kit.recap([a, b, c, m.Rectangle({ width: 1.0, height: 1.0 })], {})).toThrow(
    expect.objectContaining({ code: "E-KIT-RECAP-TOO-MANY" }),
  );
  expect(() => kit.recap([a, b], { columns: [2, 1] })).toThrow(
    expect.objectContaining({ code: "E-KIT-RECAP-COLUMNS" }),
  );
});

test("a sheet follows its recap panel", () => {
  const sheet = kit.BalanceSheet([kit.row("loans", 60, kit.ASSET)], [kit.row("deposits", 40, kit.LIAB)]);
  kit.placeRecap([sheet], {});
  const loans = sheet.block("loans").submobjects[0]!;
  expect(sheet.top("a")).toBeCloseTo(loans.top(), 6);
  expect(sheet.x("a")).toBeCloseTo(loans.getX(), 6);
  expect(sheet.span("loans")[0]).toBeCloseTo(loans.bottom(), 6);
});
