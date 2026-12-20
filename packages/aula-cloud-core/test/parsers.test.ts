// The Beff parsers of aula-cloud-core: the cloud voice JSON with its cue hashes, the metadata of
// an aula build, and the JSON bodies of the narration protocol.

import { expect, test } from "vitest";

import { Parsers } from "../src/parsers.ts";

test("CloudVoiceJson parses the voice, build and cue hashes, and refuses a missing cues list", () => {
  const value = { voice: "cloud-aura2/pandora:model:speaker", build: "the build", cues: ["a".repeat(64)] };
  const parsed = Parsers.CloudVoiceJson.safeParse(value);
  expect(parsed).toEqual({ success: true, data: value });
  expect(Parsers.CloudVoiceJson.safeParse({ voice: value.voice, build: value.build }).success).toBe(false);
  expect(Parsers.CloudVoiceJson.safeParse({ ...value, cues: [1] }).success).toBe(false);
});

test("AulaBuildJson parses the contract, errors, videos, snapshot and times", () => {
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
            items: [{ kind: "say", seconds: 1.5, text: "Hello.", timing: null }],
          },
        ],
      },
    ],
  };
  const value = {
    contract: 1,
    errors: [{ video: "video", chapter: 1, message: "bad", fix: "fix it" }],
    videos: ["video"],
    snapshot,
    times: { check: 1, narration: 2, site: 3 },
  };
  const parsed = Parsers.AulaBuildJson.safeParse(value);
  expect(parsed).toEqual({ success: true, data: value });
  expect(Parsers.AulaBuildJson.safeParse({ ...value, contract: "1" }).success).toBe(false);
  expect(Parsers.AulaBuildJson.safeParse({ ...value, times: { check: 1 } }).success).toBe(false);
  // A failed check has errors, no videos, no snapshot and null fix and chapter for a video error.
  const failed = {
    contract: 1,
    errors: [{ video: "video", chapter: null, message: "bad", fix: null }],
    videos: [],
    snapshot: null,
    times: { check: 1, narration: 0, site: 0 },
  };
  const parsedFailed = Parsers.AulaBuildJson.safeParse(failed);
  expect(parsedFailed).toEqual({ success: true, data: failed });
});

test("the narration bodies parse the cues request and the missing answer", () => {
  const request = { build: "the build", cues: ["a".repeat(64)] };
  const answer = { missing: ["b".repeat(64)] };
  expect(Parsers.NarrationCuesRequest.safeParse(request).success).toBe(true);
  expect(Parsers.NarrationCuesAnswer.safeParse(answer).success).toBe(true);
  expect(Parsers.NarrationCuesRequest.safeParse({ build: "x", cues: [1] }).success).toBe(false);
  expect(Parsers.NarrationCuesAnswer.safeParse({ missing: "no" }).success).toBe(false);
});
