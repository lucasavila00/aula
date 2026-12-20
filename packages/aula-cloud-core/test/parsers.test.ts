// Contract 1 of aula-cloud-core: the metadata file of `aula site` (a union on `result`), the
// bodies of the narration service, the host data and the lite start data, each read with its
// contract number first and refused in one line.

import { expect, test } from "vitest";

import { contractMismatch, readHostData, readLiteStart, readMetadata } from "../src/contract.ts";
import { Parsers } from "../src/parsers.ts";

const snapshot = {
  aula: "0.44.0",
  videos: [
    {
      id: "first-week",
      title: "Your first week",
      head: "a".repeat(64),
      chapters: [
        {
          id: "one",
          heading: "One",
          fingerprint: "b".repeat(64),
          picture: "c".repeat(64),
          items: [{ kind: "say", seconds: 1.5, text: "Hello.", timing: null }],
        },
      ],
    },
  ],
};

const built = {
  contract: 1,
  aula: "0.44.0",
  result: "built",
  times: { check: 5120, narration: 20_400, site: 3100 },
  site: { root: "series", series: [{ title: "Onboarding", videos: ["first-week"] }] },
  videos: [
    {
      id: "first-week",
      title: "Your first week",
      description: null,
      chapters: 4,
      page: "first-week/",
      thumbnail: null,
    },
  ],
  player: {
    files: [
      { path: "assets/app-1a2b3c.js", sha256: "9".repeat(64), bytes: 81_234 },
      { path: "lite.html", sha256: "b".repeat(64), bytes: 2210 },
    ],
    lite: "lite.html",
  },
  hosted: [{ key: `aula-ost/stems/${"4".repeat(64)}/pad-1.opus`, sha256: "4".repeat(64), bytes: 512_000 }],
  narration: {
    narrator: "cloud-aura2/pandora",
    cueVoice: "cloud-aura2/pandora:@cf/deepgram/aura-2-en:pandora",
    cueBuild: "7d1c",
    cueHashes: ["0".repeat(64)],
  },
  snapshot,
};

const failed = {
  contract: 1,
  aula: "0.44.0",
  result: "failed",
  times: { check: 5120 },
  errors: [{ video: "first-week", chapter: 2, message: "the move has no target", fix: "name a node of the scene" }],
};

test("a built and a failed metadata file parse", () => {
  expect(readMetadata(built, "0.44.0")).toEqual({ value: built });
  expect(readMetadata(failed, "0.44.0")).toEqual({ value: failed });
  // An error of the repository has no video and no chapter.
  const repository = { ...failed, errors: [{ video: null, chapter: null, message: "no entry", fix: null }] };
  expect(readMetadata(repository, "0.44.0")).toEqual({ value: repository });
});

test("a metadata file of another contract is refused in one line, with the aula that wrote it", () => {
  expect(readMetadata({ ...built, contract: 2, aula: "0.50.0" }, "0.44.0")).toEqual({
    refused: "aula 0.50.0 writes contract 2: this install reads contract 1: update aula-cloud",
  });
  expect(readMetadata({ contract: 0 }, "0.42.0")).toEqual({
    refused: "aula 0.42.0 writes contract 0: this install reads contract 1: update aula-cloud",
  });
});

test("a metadata file that is not of its type is refused with the first error of the parser", () => {
  const { aula: _, ...noAula } = built;
  const refusals = [
    readMetadata(noAula, "0.44.0"),
    readMetadata({ ...built, errors: failed.errors, times: { check: 1 } }, "0.44.0"),
    readMetadata({ ...failed, errors: [] }, "0.44.0"),
    readMetadata({ ...built, videos: [] }, "0.44.0"),
    readMetadata({ ...built, videos: [{ ...built.videos[0], page: "first-week" }] }, "0.44.0"),
    readMetadata({ contract: 1, aula: "0.44.0", videos: ["first-week"] }, "0.44.0"),
  ];
  for (const refusal of refusals) {
    expect(refusal).toEqual({
      refused: expect.stringMatching(/^aula site wrote no metadata file of contract 1 \(aula-build\.json\): \S/),
    });
    expect("refused" in refusal && refusal.refused.includes("\n")).toBe(false);
  }
  expect(refusals.at(-2)).toEqual({
    refused:
      "aula site wrote no metadata file of contract 1 (aula-build.json): the page first-week of first-week does not end with /",
  });
});

test("a built metadata file with no thumbnail, times.narration or narration is refused", () => {
  const { thumbnail: _thumbnail, ...noThumbnail } = built.videos[0] ?? {};
  const { narration: _narration, ...noNarration } = built;
  const refusals = [
    readMetadata({ ...built, videos: [noThumbnail] }, "0.44.0"),
    readMetadata({ ...built, times: { check: 5120, site: 3100 } }, "0.44.0"),
    readMetadata(noNarration, "0.44.0"),
  ];
  for (const refusal of refusals) {
    expect(refusal).toEqual({
      refused: expect.stringMatching(/^aula site wrote no metadata file of contract 1 \(aula-build\.json\): \S/),
    });
    expect("refused" in refusal && refusal.refused.includes("\n")).toBe(false);
  }
  const local = {
    ...built,
    times: { check: 5120, narration: null, site: 3100 },
    narration: null,
  };
  expect(readMetadata(local, "0.44.0")).toEqual({ value: local });
});

test("the narration bodies parse: the start, the voice, the cues and the missing answer", () => {
  expect(Parsers.NarrationStart.safeParse({ contract: 1, aula: "0.44.0", language: "pt-BR" }).success).toBe(true);
  expect(Parsers.NarrationStart.safeParse({ contract: 1, aula: "0.44.0", language: "fr" }).success).toBe(false);
  expect(Parsers.NarrationStart.safeParse({ contract: 1, language: "en" }).success).toBe(false);
  expect(Parsers.NarrationVoice.safeParse({ narrator: "cloud-aura2/pandora", cueVoice: "v" }).success).toBe(true);
  expect(Parsers.NarrationVoice.safeParse({ narrator: "cloud-aura2/pandora" }).success).toBe(false);
  expect(Parsers.NarrationCuesRequest.safeParse({ cues: ["a".repeat(64)] }).success).toBe(true);
  expect(Parsers.NarrationCuesRequest.safeParse({ cues: [1] }).success).toBe(false);
  expect(Parsers.NarrationCuesAnswer.safeParse({ missing: ["b".repeat(64)] }).success).toBe(true);
  expect(Parsers.NarrationCuesAnswer.safeParse({ missing: "no" }).success).toBe(false);
});

const host = {
  contract: 1,
  hosted: "/",
  narration: {
    narrator: "cloud-aura2/pandora",
    cueVoice: "cloud-aura2/pandora:@cf/deepgram/aura-2-en:pandora",
    cueBuild: "7d1c",
    cueFolder: "aula-cue/",
  },
};

test("the host data and the lite start data parse", () => {
  expect(readHostData(host)).toEqual({ value: host });
  const start = { contract: 1, site: "https://media.example/card/t/s/abcd/", video: "first-week", page: "first-week/" };
  expect(readLiteStart(start)).toEqual({ value: start });
});

test("a host of another contract is refused in one line; a record not of its type names the first error", () => {
  const line = "aula-cloud follows contract 2: the player of this video follows contract 1: build the video again";
  expect(contractMismatch({ host: 2 })).toBe(line);
  expect(readHostData({ ...host, contract: 2 })).toEqual({ refused: line });
  expect(readLiteStart({ contract: 2 })).toEqual({ refused: line });
  expect(readHostData({ ...host, narration: { narrator: "x" } })).toEqual({
    refused: expect.stringMatching(/^the host data \(aula-host\.json\) is not of contract 1: \S[^\n]*$/),
  });
  expect(readLiteStart({ contract: 1, site: "https://media.example/" })).toEqual({
    refused: expect.stringMatching(/^the lite start data \(aula-lite\) is not of contract 1: \S[^\n]*$/),
  });
});
