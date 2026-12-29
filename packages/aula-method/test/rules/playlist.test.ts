// The rules of the videos of a checked folder (#1392): two videos with the same music seed, or
// whose seeds pick the same music bed.
import { expect, test } from "vitest";

import type { Report, VideoFacts } from "@beff/aula";
import type { Location } from "aula-engine";

import { musicSameBed, musicSameSeed } from "../../src/rules/playlist.ts";

const at = (line: number): Location => ({ file: "index.ts", line, col: 1 });

const video = (
  localId: string,
  line: number,
  music?: { seed: string; bed: string } | null | undefined,
): VideoFacts => ({
  localId,
  place: at(line),
  music,
});

/** The findings of the playlist hook of `rule` on `videos`. */
function findings(rule: typeof musicSameSeed, videos: readonly VideoFacts[]) {
  const out: Parameters<Report>[0][] = [];
  rule.create(rule.options).playlist?.(videos, (f) => out.push(f));
  return out;
}

test("two seeds that pick the same bed give a warning that names both videos, at the first and the second", () => {
  const videos = [video("a", 1, { seed: "video-22", bed: "bed-1" }), video("b", 2, { seed: "video-30", bed: "bed-1" })];
  expect(findings(musicSameBed, videos)).toEqual([
    {
      message: 'the videos a (seed "video-22"), b (seed "video-30") get the same music bed: bed-1',
      hint: 'change the seed of one video (for example, add "-2" to it): the seed only picks the bed',
      at: at(1),
      related: [["and here", at(2)]],
    },
  ]);
  expect(findings(musicSameSeed, videos)).toEqual([]);
});

test("two videos with the same seed give music-same-seed, not also music-same-bed", () => {
  const videos = [video("a", 1, { seed: "same", bed: "bed-1" }), video("b", 2, { seed: "same", bed: "bed-1" })];
  expect(findings(musicSameSeed, videos).map((f) => f.message)).toEqual([
    'the videos a, b have the same music seed "same"',
  ]);
  expect(findings(musicSameBed, videos)).toEqual([]);
});

test("videos with other beds, or with no music, give no warning", () => {
  const videos = [
    video("a", 1, { seed: "video-22", bed: "bed-1" }),
    video("b", 2, { seed: "video-23", bed: "bed-2" }),
    video("c", 3),
    video("d", 4),
  ];
  expect([...findings(musicSameSeed, videos), ...findings(musicSameBed, videos)]).toEqual([]);
});
