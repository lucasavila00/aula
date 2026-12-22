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

test("the data of a page needs its language, its weight file and the voices of its site", () => {
  const weights = {
    url: "aula-assets/ab/aula-voice.avw",
    host: "https://v.example/",
    name: "aula-voice.avw",
    bytes: 3,
    sha256: "ab",
  };
  const required = {
    list: "site-0a1b2c3d.json",
    weights,
    language: "pt-br",
    voices: ["aula/george"],
    host: { kind: "static", version: "ab" },
  };
  const parsed = Parsers.PageData.safeParse(required);
  expect(parsed.success).toBe(true);
  if (!parsed.success) throw new Error("the page data parses");
  expect(parsed.data.voices).toEqual(["aula/george"]);
  expect(parsed.data.language).toBe("pt-br");
  const { language: _language, ...withoutLanguage } = required;
  expect(Parsers.PageData.safeParse(withoutLanguage).success).toBe(false);
  expect(Parsers.PageData.safeParse({ ...required, language: null }).success).toBe(false);
  expect(Parsers.PageData.safeParse({ ...required, language: "pt-BR" }).success).toBe(false);
  expect(Parsers.PageData.safeParse({ ...required, voices: null }).success).toBe(false);
  expect(Parsers.PageData.safeParse({ ...required, weights: weights.url }).success).toBe(false);
});
