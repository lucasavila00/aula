import { expect, test } from "vitest";

import { componentsCacheKey } from "../../scripts/components.ts";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

test("the components cache key depends on the paths and bytes of the files, not on their order", () => {
  const a = { path: "crates/a.rs", bytes: bytes("fn a() {}") };
  const b = { path: "Cargo.lock", bytes: bytes("lock") };
  const key = componentsCacheKey([a, b]);
  expect(key).toMatch(/^components-[0-9a-f]{64}$/);
  expect(componentsCacheKey([b, a])).toBe(key);
  expect(componentsCacheKey([a, { ...b, bytes: bytes("lock2") }])).not.toBe(key);
  expect(componentsCacheKey([a, { ...b, path: "Cargo.toml" }])).not.toBe(key);
  expect(componentsCacheKey([a])).not.toBe(key);
});
