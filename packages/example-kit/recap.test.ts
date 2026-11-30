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
