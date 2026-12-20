import { expect, test } from "vitest";

import { componentsCacheKey, lockedPackages } from "../../scripts/components.ts";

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

const LOCKFILE = `lockfileVersion: '9.0'

importers:

  .:
    devDependencies:
      '@x/jco':
        specifier: ^1.0.0
        version: 1.0.0
      other:
        specifier: ^2.0.0
        version: 2.0.0

packages:

  '@x/jco@1.0.0':
    resolution: {integrity: sha512-a}

snapshots:

  '@x/jco@1.0.0':
    dependencies:
      dep: 3.0.0(peer@1.0.0)
      dep-alias: dep@4.0.0

  dep@3.0.0(peer@1.0.0): {}

  dep@4.0.0:
    optionalDependencies:
      '@x/native': 5.0.0

  '@x/native@5.0.0': {}

  other@2.0.0: {}
`;

test("the locked npm packages of the components are the entries that a package reaches, and no other", () => {
  const locked = lockedPackages(LOCKFILE, ["@x/jco"]);
  expect(locked.split("\n\n").map((entry) => entry.split("\n")[0])).toEqual([
    "'@x/jco@1.0.0':",
    "'@x/native@5.0.0': {}",
    "dep@3.0.0(peer@1.0.0): {}",
    "dep@4.0.0:",
  ]);
  expect(
    lockedPackages(LOCKFILE.replace("other@2.0.0: {}", "other@2.0.0:\n    dependencies:\n      dep: 9.0.0"), [
      "@x/jco",
    ]),
  ).toBe(locked);
  expect(() => lockedPackages(LOCKFILE, ["missing"])).toThrow("no version of missing");
  expect(() => lockedPackages(LOCKFILE.replace("\n  '@x/native@5.0.0': {}\n", ""), ["@x/jco"])).toThrow(
    "no snapshot of @x/native@5.0.0",
  );
});
