import { defineProject } from "@beff/aula-core";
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

const project = (
  label: string,
  music: false | { seed: string },
): { label: string; project: ReturnType<typeof defineProject> } => ({
  label,
  project: defineProject({ id: "video", title: label, music, chapters: [] }),
});

test("two seeds that pick the same bed give a warning that names both projects", () => {
  // These two seeds pick the same take of each instrument of the pinned library.
  expect(bedName(pickBed("video-22"))).toBe(bedName(pickBed("video-30")));
  const warnings = musicCollisions([project("a", { seed: "video-22" }), project("b", { seed: "video-30" })], host);
  expect(warnings.map((w) => [w.severity, w.code, w.message])).toEqual([
    [
      "warning",
      "music-same-bed",
      `the projects a (seed "video-22"), b (seed "video-30") get the same music bed: ${bedName(pickBed("video-22"))}`,
    ],
  ]);
  expect(warnings[0]?.hint).toContain("change the seed of one project");
  expect(warnings[0]?.related).toHaveLength(1);
});

test("two projects with the same seed give a warning", () => {
  const warnings = musicCollisions([project("a", { seed: "same" }), project("b", { seed: "same" })], host);
  expect(warnings.map((w) => [w.code, w.message])).toEqual([
    ["music-same-seed", 'the projects a, b have the same music seed "same"'],
  ]);
});

test("projects with other beds, or with no music, give no warning", () => {
  expect(bedName(pickBed("video-22"))).not.toBe(bedName(pickBed("video-23")));
  const projects = [
    project("a", { seed: "video-22" }),
    project("b", { seed: "video-23" }),
    project("c", false),
    project("d", false),
  ];
  expect(musicCollisions(projects, host)).toEqual([]);
});
