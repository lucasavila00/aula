import { expect, test } from "vitest";

import { lottieOf, lottieParts } from "./lottie-parts.ts";

/** A layer of about 30,000 characters of JSON. */
const layer = (index: number) => ({ ind: index, nm: `leaf ${String(index)}`, data: "x".repeat(30_000) });

test("the parts of a Lottie animation give back the same animation, a part after each pause", async () => {
  const animation = { v: "5.7.0", fr: 15, ip: 0, op: 90, layers: Array.from({ length: 20 }, (_, i) => layer(i)) };
  const parts = lottieParts(animation);
  // The head, then the layers in parts of about 200,000 characters.
  expect(parts.length).toBeGreaterThan(3);
  expect(parts.slice(1).every((part) => part.length <= 200_000 + 40_000)).toBe(true);
  let pauses = 0;
  const back = await lottieOf(parts, () => {
    pauses++;
    return Promise.resolve();
  });
  expect(back).toEqual(animation);
  expect(pauses).toBe(parts.length - 1);
});
