// #1466: absent, `null` and `undefined` are the same absent value in the JSON formats
// this package parses: every optional field of a `package.json` and of the page hosts
// parses in all three spellings, and a present value parses as itself.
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

test("the data of a page parses with its voices absent, null or undefined, and needs its language", () => {
  // `language` is required declared data (#1459 follow-up): only the optional `voices` varies.
  const required = {
    bundle: "bundle-0a1b2c3d.json",
    weights: "aula-assets/ab/aula-voice.avw",
    language: "en" as const,
  };
  for (const value of [undefined, null] as const) {
    const parsed = Parsers.PageData.safeParse({ ...required, voices: value });
    expect(parsed.success).toBe(true);
    if (!parsed.success) throw new Error("the absent-spelled page data parses");
    expect(parsed.data.voices ?? "absent").toBe("absent");
    expect(parsed.data.language).toBe("en");
  }
  expect(Parsers.PageData.safeParse(required).success).toBe(true);
  const { language: _language, ...withoutLanguage } = required;
  expect(Parsers.PageData.safeParse(withoutLanguage).success).toBe(false);
  expect(Parsers.PageData.safeParse({ ...required, language: null }).success).toBe(false);
  const present = Parsers.PageData.safeParse({ ...required, voices: ["aula/aula"], language: "pt-BR" });
  expect(present.success).toBe(true);
  if (!present.success) throw new Error("the present page data parses");
  expect(present.data.voices).toEqual(["aula/aula"]);
  expect(present.data.language).toBe("pt-BR");
});
