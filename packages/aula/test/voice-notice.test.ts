// The notice of a non-commercial voice (#1438, #1460): a video spoken by a Phonon 40M voice
// (CC BY-NC 4.0) shows `VOICE_NOTICE` first, then its own notice; no theme part removes it. The
// voice is the one that speaks: the video's narrator, or the run's voice (a pick, `--voice`).
// English voices add nothing.
import { expect, test } from "vitest";

import { AulaSeries, AulaVideo, resolveVideo, resolveVideos } from "../src/video.ts";
import { AulaThumbnail } from "../src/thumbnail.ts";
import * as m from "../src/manim.ts";
import { say } from "../src/engine.ts";
import { VOICE_NOTICE } from "aula-engine";
import { EN, resolvedVideo } from "./test-inputs.ts";
import { videoRun } from "../src/index.ts";
import { nodeEngine } from "../src/node.ts";

const video = (theme: m.ThemePart, id: string) =>
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id,
    title: say`V`,
    music: false,
    chapters: [],
    theme,
  });
const notice = async (theme: m.ThemePart) => (await resolvedVideo(video(theme, "v"))).theme.picture.notice;

test("a video with a Phonon 40M voice shows the voice notice", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(await notice({ narration: { narrator: "phonon/debora" } })).toBe(VOICE_NOTICE);
});

test("the voice notice comes first, before the notice of the video, and false does not remove it", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(await notice({ picture: { notice: "Draft" }, narration: { narrator: "phonon/debora" } })).toBe(
    `${VOICE_NOTICE} · Draft`,
  );
  expect(await notice({ picture: { notice: false }, narration: { narrator: "phonon/debora" } })).toBe(VOICE_NOTICE);
});

test("a series gives the notice to each video whose voice is non-commercial", async () => {
  await using run = await videoRun(await nodeEngine());
  const series = AulaSeries({
    id: "s",
    title: "S",
    theme: { narration: { narrator: "phonon/davi" } },
    videos: [video({}, "a"), video({ narration: { narrator: "aula/aula" } }, "b")],
  });
  const [a, b] = resolveVideos(series, EN).videos.map((each) => each.theme.picture.notice);
  expect(a).toBe(VOICE_NOTICE);
  expect(b).toBe(false);
});

test("the run's voice gives the notice: a pick of a Phonon 40M voice adds it, and --notice keeps it", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(await notice({ narration: { narrator: "phonon/zoey" } })).toBe(false);
  expect(await notice({})).toBe(false);
  const picked = resolveVideo(video({}, "v"), { ...EN, language: "pt-BR", voice: () => "phonon/debora" });
  expect(picked.theme.narration.narrator).toBe("phonon/debora");
  expect(picked.recommended).toBe("aula/aula");
  expect(picked.theme.picture.notice).toBe(VOICE_NOTICE);
  const noticed = resolveVideo(video({}, "v"), { ...EN, voice: () => "phonon/davi", notice: "Lesson 1" });
  expect(noticed.theme.picture.notice).toBe(`${VOICE_NOTICE} · Lesson 1`);
});
