// The metadata file of `aula build` (metadata.ts): contract 1, the one-line refusal of a too-old
// aula or an unknown contract, and the errors of a failed check.

import { expect, test } from "vitest";

import { CONTRACT_AULA } from "aula-cloud-core";

import { errorsText, parseMetadata, tooOldAula, unknownContract } from "../src/metadata.ts";

const snapshot = {
  aula: "0.42.0",
  videos: [
    {
      id: "video",
      title: "A video",
      head: "a".repeat(64),
      chapters: [
        {
          id: "one",
          heading: "One",
          fingerprint: "b".repeat(64),
          items: [{ kind: "say", seconds: 1, text: "Hello." }],
        },
      ],
    },
  ],
};

const metadata = {
  contract: 1,
  errors: [],
  videos: ["video"],
  snapshot,
  times: { check: 10, narration: 20, site: 30 },
};

test("a contract-1 metadata file parses with its errors, videos, snapshot and times", () => {
  expect(parseMetadata(JSON.stringify(metadata), "0.42.0")).toEqual({ metadata });
  const failed = {
    ...metadata,
    errors: [{ video: "video", chapter: 1, message: "a broken chapter", fix: "fix it" }],
    videos: [],
    snapshot: null,
    times: { check: 10, narration: 0, site: 0 },
  };
  expect(parseMetadata(JSON.stringify(failed), "0.42.0")).toEqual({ metadata: failed });
  expect(parseMetadata("not json", "0.42.0")).toEqual({ bad: "the metadata file (aula-build.json) is not JSON" });
  expect(parseMetadata(JSON.stringify({ ...metadata, times: { check: 1 } }), "0.42.0")).toEqual({
    bad: "the metadata file has a bad shape",
  });
});

test("a metadata file of a newer contract is refused with one line and the aula version", () => {
  const parsed = parseMetadata(JSON.stringify({ ...metadata, contract: 2 }), "0.50.0");
  expect(parsed).toEqual({ refused: unknownContract("0.50.0", 2) });
  expect(parsed).toEqual({
    refused: "aula 0.50.0 writes contract 2: this install reads up to 1: update aula-cloud",
  });
  // Without the package version, the snapshot names the aula that wrote it.
  expect(
    parseMetadata(JSON.stringify({ ...metadata, contract: 2, snapshot: { ...snapshot, aula: "0.50.0" } }), null),
  ).toEqual({
    refused: "aula 0.50.0 writes contract 2: this install reads up to 1: update aula-cloud",
  });
});

test("an aula older than the first with aula build is refused with one line", () => {
  // The first release of contract 1, or, before a release writes it, the aula of the install.
  const first = CONTRACT_AULA[1]?.first ?? "0.42.0";
  expect(tooOldAula("0.41.0", "0.42.0")).toBe(`aula 0.41.0 has no aula build: use aula ${first} or later`);
  expect(tooOldAula(first, "0.42.0")).toBeNull();
  expect(tooOldAula("99.0.0", "0.42.0")).toBeNull();
});

test("the errors of the check become one line for each error, with its fix", () => {
  expect(
    errorsText([
      { video: "video", chapter: null, message: "the video failed", fix: null },
      { video: "video", chapter: 2, message: "bad say", fix: "fix the say" },
    ]),
  ).toBe("video: the video failed\nvideo chapter 2: bad say\n  fix the say");
});
