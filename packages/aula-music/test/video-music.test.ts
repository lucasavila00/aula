import { AulaThumbnail, AulaVideo, m, say, videoRun } from "@beff/aula";
import type { Rule, SayTimelineItem, VideoFacts } from "@beff/aula";
import { getG2pMemoized, type Host } from "aula-engine";
import { bedName, pickBed } from "../src/music.ts";
import { beforeAll, expect, test } from "vitest";

import { seriesChecks } from "../src/video-music.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

beforeAll(async () => {});

/** A host that puts each project at line 1 of `index.ts`. */
const host: Host = {
  frames: () => [
    { function: "", file: "", line: 0, col: 0 },
    { function: "", file: "index.ts", line: 1, col: 1 },
  ],
  name: () => undefined,
  exists: () => false,
};

/** A rule that keeps the videos that its series hook gets, and reports one finding. */
const keeping = (seen: VideoFacts[][]): Rule => ({
  id: "test-series",
  options: {},
  create: () => ({
    series(videos, report) {
      seen.push([...videos]);
      report({ message: `${String(videos.length)} videos`, at: videos[0]?.place });
    },
  }),
});

const video = (id: string, title: SayTimelineItem, music: false | { seed: string }, rule?: Rule | null | undefined) =>
  resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id,
      title,
      music,
      chapters: [],
      theme: { music: { track: "major-125" }, ...(rule == null ? {} : { ruleSet: [rule] }) },
    }),
  );

test("the series hook of each rule runs one time with the facts of every video", async () => {
  await using run = await videoRun(await nodeEngine());
  const seen: VideoFacts[][] = [];
  const rule = keeping(seen);
  const videos = await Promise.all([
    video("a", say`a`, { seed: "video-22" }, rule),
    video("b", say`b`, false, rule),
    video("c", say`c`, false),
  ]);
  const found = seriesChecks(engine, videos, host);
  expect(seen).toEqual([
    [
      {
        id: "a",
        place: { file: "index.ts", line: 1, col: 1 },
        music: { seed: "video-22", bed: bedName("major-125", pickBed(engine, "major-125", "video-22")) },
      },
      { id: "b", place: { file: "index.ts", line: 1, col: 1 }, music: undefined },
      { id: "c", place: { file: "index.ts", line: 1, col: 1 }, music: undefined },
    ],
  ]);
  expect(found.map((d) => [d.severity, d.code, d.message])).toEqual([["warning", "test-series", "3 videos"]]);
});

test("videos with no rule give no finding", async () => {
  await using run = await videoRun(await nodeEngine());
  const videos = await Promise.all([video("a", say`a`, { seed: "same" }), video("b", say`b`, { seed: "same" })]);
  expect(seriesChecks(engine, videos, host)).toEqual([]);
});
