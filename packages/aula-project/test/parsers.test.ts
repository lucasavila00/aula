// #1466: absent, `null` and `undefined` are the same absent value in the JSON formats
// this package parses: every optional field of a `package.json` parses in all three spellings, and a present value parses as itself.
import { expect, test } from "vitest";

import { Parsers } from "../src/parsers.ts";

test("each optional field of a package.json parses absent, as null and as undefined", () => {
  const fields = ["name", "version", "exports", "module", "main", "workspaces"] as const;
  for (const field of fields) {
    expect(Parsers.PackageJson.safeParse({}).success).toBe(true);
    expect(Parsers.PackageJson.safeParse({ [field]: null }).success).toBe(true);
    expect(Parsers.PackageJson.safeParse({ [field]: undefined }).success).toBe(true);
  }
});

test("present package.json fields pass through; an absent exports is no exports", () => {
  const parsed = Parsers.PackageJson.safeParse({
    name: "pkg",
    version: "1.2.3",
    exports: { ".": "./index.js" },
    workspaces: ["packages/*"],
  });
  expect(parsed.success).toBe(true);
  if (!parsed.success) throw new Error("the present fields parse");
  expect(parsed.data.name).toBe("pkg");
  expect(parsed.data.exports).toEqual({ ".": "./index.js" });
  expect(parsed.data.main ?? "absent").toBe("absent");

  const nulled = Parsers.PackageJson.safeParse({ name: null, exports: null });
  expect(nulled.success).toBe(true);
  if (!nulled.success) throw new Error("the null fields parse");
  expect(nulled.data.name ?? "absent").toBe("absent");
  expect(nulled.data.exports ?? "absent").toBe("absent");
});
