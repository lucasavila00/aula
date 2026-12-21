// The message of a version: the writer and the parser agree, and the parser refuses any other shape.

import { expect, test } from "vitest";

import { parseVersion, type Version, versionMessage, versionsOf } from "../src/version.ts";

const SOURCE = "3f2a9c1e3f2a9c1e3f2a9c1e3f2a9c1e3f2a9c1e";
const ONE = "1a2b3c41a2b3c41a2b3c41a2b3c41a2b3c41a2b3";
const TWO = "5d6e7f85d6e7f85d6e7f85d6e7f85d6e7f85d6e7";
const MAIN = "9".repeat(40);

const version: Version = {
  number: 4,
  title: "Add the doubling example",
  draft: "ana-doubling-example-1219",
  source: SOURCE,
  base: ONE,
  publishedBy: "ana@acme.com",
  aula: "0.41.0",
  squashed: [
    { commit: ONE, subject: "Narration: the example" },
    { commit: TWO, subject: "Timeline: the coin drops" },
  ],
  date: "2026-12-19T10:00:00.000Z",
  commit: MAIN,
};

test("a version message parses back to the same version", () => {
  const message = versionMessage(version);
  expect(message).toBe(
    [
      "Add the doubling example",
      "",
      "Draft: ana-doubling-example-1219",
      `Source: ${SOURCE}`,
      `Base: ${ONE}`,
      "Published-by: ana@acme.com",
      "Aula: 0.41.0",
      `Squashed: ${ONE} Narration: the example`,
      `Squashed: ${TWO} Timeline: the coin drops`,
      "",
    ].join("\n"),
  );
  expect(parseVersion({ hash: MAIN, message, date: version.date }, 4)).toEqual(version);
  expect(
    versionsOf([{ hash: MAIN, message: versionMessage({ ...version, base: null }), date: version.date }])[0]?.base,
  ).toBeNull();
});

const parse = (message: string) => parseVersion({ hash: MAIN, message, date: version.date }, 4);

test("the parser refuses a message of another shape", () => {
  const good = versionMessage(version);
  expect(parse(good.replace(`Base: ${ONE}`, "Base: none"))).toHaveProperty("refused");
  expect(parse(good.replace(`Base: ${ONE}\n`, ""))).toHaveProperty("refused");
  expect(parse("Merge branch 'x'\n")).toHaveProperty("refused");
  expect(parse(good.replace("Aula: 0.41.0\n", ""))).toHaveProperty("refused");
  expect(parse(good.replace("Aula:", "Approved-by: ben@acme.com\nAula:"))).toHaveProperty("refused");
  expect(parse(good.replace(/Squashed: .*\n/g, ""))).toHaveProperty("refused");
  expect(parse(good.replace("\n\n", "\n"))).toHaveProperty("refused");
  expect(() => versionsOf([{ hash: MAIN, message: "Initial commit\n", date: version.date }])).toThrow(/not a version/);
});

test("the writer keeps each field on one line", () => {
  const message = versionMessage({ ...version, title: "Two\nlines", publishedBy: "a\nb" });
  expect(message.split("\n")[0]).toBe("Two lines");
  const parsed = parse(message);
  expect("refused" in parsed ? null : parsed.publishedBy).toBe("a b");
});
