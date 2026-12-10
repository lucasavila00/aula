import { AulaVideo, say } from "@beff/aula-core";
import type { SayRow } from "@beff/aula-core";
import { type Host, loadEngine } from "@beff/aula-core/run";
import { bedName, pickBed } from "@beff/aula-narration";
import { beforeAll, expect, test } from "vitest";

import { musicCollisions } from "./music.ts";

beforeAll(async () => {
  await loadEngine();
});

/** A host that puts each project at line 1 of `<title>.ts`. */
const host: Host = {
  frames: () => [
    { function: "", file: "", line: 0, col: 0 },
    { function: "", file: "index.ts", line: 1, col: 1 },
  ],
  name: () => undefined,
  exists: () => false,
};

const video = (
  title: SayRow,
  music: false | { seed: string },
): { label: string; video: ReturnType<typeof AulaVideo> } => {
  const made = AulaVideo({ id: "video", title, music, chapters: [] });
  return { label: made.title, video: made };
};

test("two seeds that pick the same bed give a warning that names both projects", () => {
  // These two seeds pick the same take of each instrument of the pinned library.
  expect(bedName(pickBed("video-22"))).toBe(bedName(pickBed("video-30")));
  const warnings = musicCollisions([video(say`a`, { seed: "video-22" }), video(say`b`, { seed: "video-30" })], host);
  expect(warnings.map((w) => [w.severity, w.code, w.message])).toEqual([
    [
      "warning",
      "music-same-bed",
      `the videos a (seed "video-22"), b (seed "video-30") get the same music bed: ${bedName(pickBed("video-22"))}`,
    ],
  ]);
  expect(warnings[0]?.hint).toContain("change the seed of one video");
  expect(warnings[0]?.related).toHaveLength(1);
});

test("two projects with the same seed give a warning", () => {
  const warnings = musicCollisions([video(say`a`, { seed: "same" }), video(say`b`, { seed: "same" })], host);
  expect(warnings.map((w) => [w.code, w.message])).toEqual([
    ["music-same-seed", 'the videos a, b have the same music seed "same"'],
  ]);
});

test("projects with other beds, or with no music, give no warning", () => {
  expect(bedName(pickBed("video-22"))).not.toBe(bedName(pickBed("video-23")));
  const projects = [
    video(say`a`, { seed: "video-22" }),
    video(say`b`, { seed: "video-23" }),
    video(say`c`, false),
    video(say`d`, false),
  ];
  expect(musicCollisions(projects, host)).toEqual([]);
});
