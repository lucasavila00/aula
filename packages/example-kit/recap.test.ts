import { expect, test } from "vitest";
import { Rectangle } from "@beff/lonim";

import { recap } from "./index.ts";

test("three panels at most", () => {
  const [a, b, c] = [
    Rectangle({ width: 1.0, height: 1.0 }),
    Rectangle({ width: 2.0, height: 1.0 }),
    Rectangle({ width: 1.0, height: 1.0 }),
  ];
  expect(recap([a, b, c], {}).length).toBe(3);
  expect(recap([a, b, c], { columns: [2, 1] }).length).toBe(3);
  expect(() => recap([a, b, c, Rectangle({ width: 1.0, height: 1.0 })], {})).toThrow(
    expect.objectContaining({ code: "E-KIT-RECAP-TOO-MANY" }),
  );
  expect(() => recap([a, b], { columns: [2, 1] })).toThrow(expect.objectContaining({ code: "E-KIT-RECAP-COLUMNS" }));
});
