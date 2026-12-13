// #1466: absent, `null` and `undefined` are the same absent value in the JSON formats
// this package parses: every optional field of a `package.json` and of the page hosts
// parses in all three spellings, and a present value parses as itself.
import { expect, test } from "vitest";

import { Parsers } from "./parsers.ts";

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

test("the optional hosts parse absent, as null and as undefined", () => {
  const required = { voice: "a/", music: "b/", phonon: "c/" };
  for (const value of [undefined, null] as const) {
    const parsed = Parsers.Hosts.safeParse({ ...required, voicePt: value, language: value });
    expect(parsed.success).toBe(true);
    if (!parsed.success) throw new Error("the absent-spelled hosts parse");
    expect(parsed.data.voicePt ?? "absent").toBe("absent");
    expect(parsed.data.language ?? "absent").toBe("absent");
  }
  expect(Parsers.Hosts.safeParse(required).success).toBe(true);
  const present = Parsers.Hosts.safeParse({ ...required, voicePt: "p/", language: "pt-BR" });
  expect(present.success).toBe(true);
  if (!present.success) throw new Error("the present hosts parse");
  expect(present.data.voicePt).toBe("p/");
  expect(present.data.language).toBe("pt-BR");
});
