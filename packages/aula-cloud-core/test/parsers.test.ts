// The Beff parsers of aula-cloud-core: the cloud voice JSON with its cue hashes, the result of a
// cloud-build, and the JSON bodies of the narration protocol.

import { expect, test } from "vitest";

import { Parsers } from "../src/parsers.ts";

test("CloudVoiceJson parses the voice, build and cue hashes, and refuses a missing cues list", () => {
  const value = { voice: "cloud/voice:model:speaker", build: "the build", cues: ["a".repeat(64)] };
  const parsed = Parsers.CloudVoiceJson.safeParse(value);
  expect(parsed).toEqual({ success: true, data: value });
  expect(Parsers.CloudVoiceJson.safeParse({ voice: value.voice, build: value.build }).success).toBe(false);
  expect(Parsers.CloudVoiceJson.safeParse({ ...value, cues: [1] }).success).toBe(false);
});

test("CloudBuildResult parses the contract, errors, snapshot videos, changes and times", () => {
  const value = {
    contract: 1,
    errors: [{ video: "video", chapter: 1, message: "bad", fix: "fix it" }],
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
    changes: { aula: null, videos: [{ id: "video", state: "new" }] },
    times: { check: 1, narration: 2, site: 3, diff: 4 },
  };
  const parsed = Parsers.CloudBuildResult.safeParse(value);
  expect(parsed).toEqual({ success: true, data: value });
  expect(Parsers.CloudBuildResult.safeParse({ ...value, contract: "1" }).success).toBe(false);
  expect(Parsers.CloudBuildResult.safeParse({ ...value, times: { check: 1 } }).success).toBe(false);
  // A failed check has errors, no videos, no changes and null fix and chapter for a video error.
  const failed = {
    contract: 1,
    errors: [{ video: "video", chapter: null, message: "bad", fix: null }],
    videos: [],
    changes: null,
    times: { check: 1, narration: 0, site: 0, diff: 0 },
  };
  const parsedFailed = Parsers.CloudBuildResult.safeParse(failed);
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
