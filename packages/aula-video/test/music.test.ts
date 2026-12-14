import { AulaVideo, say } from "@beff/aula-core";
import type { Rule, SayTimelineItem, VideoFacts } from "@beff/aula-core";
import { type Host, loadEngine } from "@beff/aula-core/run";
import { bedName, pickBed } from "@beff/aula-narration";
import { beforeAll, expect, test } from "vitest";

import { seriesChecks } from "../src/music.ts";
import { resolvedVideo } from "@beff/aula-core/test-inputs";

beforeAll(async () => {
  await loadEngine();
});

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
  resolvedVideo(AulaVideo({ id, title, music, chapters: [], ...(rule == null ? {} : { theme: { ruleSet: [rule] } }) }));

test("the series hook of each rule runs one time with the facts of every video", () => {
  const seen: VideoFacts[][] = [];
  const rule = keeping(seen);
  const found = seriesChecks(
    [video("a", say`a`, { seed: "video-22" }, rule), video("b", say`b`, false, rule), video("c", say`c`, false)],
    host,
  );
  expect(seen).toEqual([
    [
      {
        id: "a",
        place: { file: "index.ts", line: 1, col: 1 },
        music: { seed: "video-22", bed: bedName(pickBed("video-22")) },
      },
      { id: "b", place: { file: "index.ts", line: 1, col: 1 }, music: undefined },
      { id: "c", place: { file: "index.ts", line: 1, col: 1 }, music: undefined },
    ],
  ]);
  expect(found.map((d) => [d.severity, d.code, d.message])).toEqual([["warning", "test-series", "3 videos"]]);
});

test("videos with no rule give no finding", () => {
  expect(seriesChecks([video("a", say`a`, { seed: "same" }), video("b", say`b`, { seed: "same" })], host)).toEqual([]);
});
