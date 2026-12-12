// The `theme-no-base` warning (#1402): a video with no base theme gets it from `aula check`
// (the check of a project), one time for the video. `base: {}` (only the core) and a base theme
// of its own turn it off. The core knows no base theme beyond the slot; this package warns.
import { AulaSeries, AulaVideo, m, seriesVideos, say } from "@beff/aula-core";
import { v8Frames, type Host } from "@beff/aula-core/run";
import { expect, test } from "vitest";

import { checkProject } from "./check.ts";

/** A host with no files: each path exists, each frame is a V8 frame. */
const host: Host = { frames: v8Frames, name: (file) => file, exists: () => true };

/** The findings of `aula check` (the order pass) on `project`. */
const checked = (project: AulaVideo) => checkProject(project, host, null, () => Promise.resolve());

/** The `theme-no-base` findings of `project`. */
const warningsOf = async (project: AulaVideo) =>
  (await checked(project)).findings.filter((finding) => finding.code === "theme-no-base");

test("a video with no base gets theme-no-base, once, with its message and hint", async () => {
  const video = AulaVideo({ id: "v", title: say`V`, music: false, chapters: [] });
  const warnings = await warningsOf(video);
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toMatchObject({
    severity: "warning",
    code: "theme-no-base",
    message: "the video has no base theme",
    hint: "give base: method() of @beff/aula-method, or your own base theme. Give base: {} to use only the core",
  });
  // It is a warning: the check has no error from it.
  expect((await checked(video)).errors).toBe(0);
});

test("base: {} and a base theme of its own give no theme-no-base", async () => {
  const coreOnly = AulaVideo({ id: "v", title: say`V`, music: false, base: {}, chapters: [] });
  expect(await warningsOf(coreOnly)).toEqual([]);
  const ownBase: m.ThemePart = { picture: { background: "#101010" } };
  const withBase = AulaVideo({ id: "v", title: say`V`, music: false, base: ownBase, chapters: [] });
  expect(await warningsOf(withBase)).toEqual([]);
});

test("a base of a series above the video gives no theme-no-base; the video's own base wins over it", async () => {
  const rootBase: m.ThemePart = { picture: { background: "#101010" } };
  const series = AulaSeries({
    id: "s",
    title: "S",
    base: rootBase,
    videos: [
      AulaVideo({ id: "plain", title: say`P`, music: false, chapters: [] }),
      AulaSeries({
        id: "inner",
        title: "Inner",
        videos: [AulaVideo({ id: "nested", title: say`N`, music: false, base: {}, chapters: [] })],
      }),
    ],
  });
  const { videos } = seriesVideos(series);
  for (const { video } of videos) expect(await warningsOf(video)).toEqual([]);
  expect(videos[0]?.video.base).toBe(rootBase);
  expect(videos[1]?.video.base).toEqual({});
});
