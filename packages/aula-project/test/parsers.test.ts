// #1466: absent, `null` and `undefined` are the same absent value in the JSON formats
// this package parses: the version of a `package.json` parses in all three spellings, and a present value parses as itself.
import { expect, test } from "vitest";

import { Parsers } from "../src/parsers.ts";

test("the version of a package.json parses absent, as null and as undefined", () => {
  for (const manifest of [{}, { version: null }, { version: undefined }, { version: "1.2.3", name: "pkg" }]) {
    expect(Parsers.PackageJson.safeParse(manifest).success).toBe(true);
  }
  const parsed = Parsers.PackageJson.safeParse({ version: "1.2.3" });
  expect(parsed.success && parsed.data.version).toBe("1.2.3");
  expect(Parsers.PackageJson.safeParse({ version: 1 }).success).toBe(false);
});
