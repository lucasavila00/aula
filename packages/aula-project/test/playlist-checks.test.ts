import { AulaThumbnail, AulaVideo, m, say, videoRun } from "@beff/aula";
import type { Rule, SayTimelineItem, VideoFacts } from "@beff/aula";
import type { Host } from "aula-engine";
import { expect, test } from "vitest";

import { playlistChecks } from "../src/playlist-checks.ts";
import { EN, resolvedVideo } from "@beff/aula/test";
import { pageEngine } from "aula-engine/test";

/** A host that puts each project at line 1 of `index.ts`. */
const host: Host = {
  frames: () => [
    { function: "", file: "", line: 0, col: 0 },
    { function: "", file: "index.ts", line: 1, col: 1 },
  ],
  name: () => undefined,
  exists: () => false,
};

/** A rule that keeps the videos that its playlist hook gets, and reports one finding. */
const keeping = (seen: VideoFacts[][]): Rule => ({
  summary: "A playlist reports its videos.",
  options: {},
  create: () => ({
    playlist(videos, report) {
      seen.push([...videos]);
      report({ message: `${String(videos.length)} videos`, at: videos[0]?.place });
    },
  }),
});

const video = (id: string, title: SayTimelineItem, music: false | { seed: string }, rule?: Rule | null | undefined) =>
  resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      title,
      music,
      chapters: [],
      theme: { music: { track: "major-125" }, ...(rule == null ? {} : { rules: { "test-playlist": rule } }) },
    }),
    { ...EN, id },
  );

test("the playlist hook of each rule runs one time with the facts of every video", async () => {
  await using _run = await videoRun(await pageEngine());
  const seen: VideoFacts[][] = [];
  const rule = keeping(seen);
  const videos = await Promise.all([
    video("a", say`a`, { seed: "video-22" }, rule),
    video("b", say`b`, false, rule),
    video("c", say`c`, false),
  ]);
  const found = playlistChecks(
    videos.map((one) => ({ video: one, bed: one.music === false ? null : "major-125: pulse-1" })),
    host,
  );
  expect(seen).toEqual([
    [
      {
        id: "a",
        place: { file: "index.ts", line: 1, col: 1 },
        music: { seed: "video-22", bed: "major-125: pulse-1" },
      },
      { id: "b", place: { file: "index.ts", line: 1, col: 1 }, music: undefined },
      { id: "c", place: { file: "index.ts", line: 1, col: 1 }, music: undefined },
    ],
  ]);
  expect(found.map((d) => [d.severity, d.code, d.message])).toEqual([["warning", "test-playlist", "3 videos"]]);
});

test("videos with no rule give no finding", async () => {
  await using _run = await videoRun(await pageEngine());
  const videos = await Promise.all([video("a", say`a`, { seed: "same" }), video("b", say`b`, { seed: "same" })]);
  expect(
    playlistChecks(
      videos.map((one) => ({ video: one, bed: "same" })),
      host,
    ),
  ).toEqual([]);
});
