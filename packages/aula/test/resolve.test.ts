// A video is derived from what its author wrote and the inputs of the run (#1461): each input,
// changed alone, changes the resolved video.
import { expect, test } from "vitest";

import { AulaThumbnail, AulaVideo, m, resolveVideo, say, videoRun } from "../src/index.ts";
import { EN } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

test("each input changes the resolved video", async () => {
  await using _run = await videoRun(await pageEngine());
  const video = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "v",
    title: say`V`,
    music: false,
    chapters: [],
  });
  const base = resolveVideo(video, EN);
  expect(resolveVideo(video, { ...EN, repositoryTheme: { picture: { ink: "#123456" } } }).theme.picture.ink).toBe(
    "#123456",
  );
  expect(base.theme.picture.ink).not.toBe("#123456");
  expect(resolveVideo(video, { ...EN, language: "pt-br" }).language).toBe("pt-br");
  expect(
    resolveVideo(video, { ...EN, repositoryTheme: { narration: { narrator: "phonon/maeve" } } }).theme.narration
      .narrator,
  ).toBe("phonon/maeve");
  expect(base.theme.narration.narrator).toBe("aula/george");
  expect(resolveVideo(video, { ...EN, repositoryTheme: { picture: { notice: "Draft" } } }).theme.picture.notice).toBe(
    "Draft",
  );
  expect(base.theme.picture.notice).toBe(false);
});
