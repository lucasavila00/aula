import { videoRun } from "@beff/aula/commands";
import type { Rule, VideoFacts } from "@beff/aula";
import { expect, test } from "vitest";

import { playlistChecks } from "../src/playlist-checks.ts";
import { resolvedVideo } from "@beff/aula/test";
import { pageEngine } from "aula-engine/test";

/** A host that names each file by its path. */
const host = { name: () => undefined };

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

const video = (localId: string, seed: string | null | undefined, rule?: Rule | null | undefined) =>
  resolvedVideo({
    localId,
    title: localId,
    seed,
    theme: { music: { track: "major-125" }, ...(rule == null ? {} : { rules: { "test-playlist": rule } }) },
  });

test("the playlist hook of each rule runs one time with the facts of every video", async () => {
  await using _run = await videoRun(await pageEngine());
  const seen: VideoFacts[][] = [];
  const rule = keeping(seen);
  const videos = await Promise.all([video("a", "video-22", rule), video("b", null, rule), video("c", null)]);
  const found = playlistChecks(
    videos.map((one) => ({ video: one, bed: one.music === false ? null : "major-125: pulse-1" })),
    host,
  );
  expect(seen).toEqual([
    [
      {
        localId: "a",
        place: { file: "aula.json", line: 1, col: 1 },
        music: { seed: "video-22", bed: "major-125: pulse-1" },
      },
      { localId: "b", place: { file: "aula.json", line: 1, col: 1 }, music: undefined },
      { localId: "c", place: { file: "aula.json", line: 1, col: 1 }, music: undefined },
    ],
  ]);
  expect(found.map((d) => [d.severity, d.code, d.message])).toEqual([["warning", "test-playlist", "3 videos"]]);
});

test("videos with no rule give no finding", async () => {
  await using _run = await videoRun(await pageEngine());
  const videos = await Promise.all([video("a", "same"), video("b", "same")]);
  expect(
    playlistChecks(
      videos.map((one) => ({ video: one, bed: "same" })),
      host,
    ),
  ).toEqual([]);
});
