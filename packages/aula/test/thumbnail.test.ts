// The thumbnail of a video (#1642): the default export of its own module, `AulaThumbnail((theme) =>
// mobject)`, drawn as one frame on the background of the theme of the video.
import { expect, test } from "vitest";

import { stackFrames } from "aula-engine";
import { AulaThumbnail, renderThumbnail, videoRun } from "../src/index.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const host = { frames: (made: Error) => stackFrames(tested, made), name: (file: string) => file, exists: () => true };

const video = await resolvedVideo({});

test("an error of the code of a thumbnail has the prefix of the thumbnail", async () => {
  await using _run = await videoRun(await pageEngine());
  const thumbnail = AulaThumbnail(() => {
    throw new Error("no shape");
  });
  const thrown = renderThumbnail(video, thumbnail, { host });
  expect(thrown.diagnostics.map((d) => d.message)).toEqual(["no shape"]);
});
