import { expect, test } from "vitest";

import { pick } from "./pick.ts";

test("pick takes the named fields, in the order of the keys", () => {
  const source = { a: 1, b: "two", c: true, d: 4 };
  expect(pick(source, ["c", "a"])).toEqual({ c: true, a: 1 });
  expect(Object.keys(pick(source, ["c", "a"]))).toEqual(["c", "a"]);
  expect(pick(source, [])).toEqual({});
});

test("pick keeps a field whose value is undefined, and does not mutate the source", () => {
  const source: { a: number | null | undefined; b: string } = { a: undefined, b: "two" };
  const picked = pick(source, ["a"]);
  expect(Object.hasOwn(picked, "a")).toBe(true);
  expect(picked.a).toBeUndefined();
  expect(source).toEqual({ a: undefined, b: "two" });
});
