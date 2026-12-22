// The thumbnail of a video (#1642): the default export of its own module, `AulaThumbnail((theme) =>
// mobject)`, drawn as one frame on the background of the theme of the video.
import { expect, test } from "vitest";

import { AulaError, diagnosticOf, runUserCode, stackFrames } from "aula-engine";
import { AulaThumbnail, AulaVideo, m, renderThumbnail, say, videoRun } from "../src/index.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const host = { frames: (made: Error) => stackFrames(tested, made), name: (file: string) => file, exists: () => true };

const video = await resolvedVideo(
  AulaVideo({
    id: "v",
    title: say`V`,
    music: false,
    chapters: [],
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
  }),
);

test("an error of the code of a thumbnail has the prefix of the thumbnail", async () => {
  await using _run = await videoRun(await pageEngine());
  const module = {
    default: AulaThumbnail(() => {
      throw new Error("no shape");
    }),
  };
  const thrown = renderThumbnail(video, module, { host });
  expect(thrown.diagnostics.map((d) => d.message)).toEqual(["video v, thumbnail: no shape"]);
});

test("a video with no thumbnail function is thumbnail-missing at the AulaVideo call, with the file to write", async () => {
  await using _opened = await videoRun(await pageEngine());
  const run = runUserCode(() =>
    // @ts-expect-error The thumbnail is required.
    AulaVideo({ id: "v", title: say`V`, music: false, chapters: [] }),
  );
  const thrown = run._tag === "Left" ? run.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(tested, thrown, "", host);
  expect(diagnostic.code).toBe("thumbnail-missing");
  expect(diagnostic.hint).toContain('thumbnail: () => import("./thumbnail.ts")');
  expect(diagnostic.hint).toContain("export default AulaThumbnail((theme) =>");
});
