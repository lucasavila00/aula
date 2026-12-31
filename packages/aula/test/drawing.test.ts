// A drawing, `AulaDrawing((theme) => mobject)`: one frame on the background of the theme.
import { expect, test } from "vitest";

import { stackFrames } from "aula-engine";
import { AulaDrawing } from "../src/index.ts";
import { renderDrawing, videoRun } from "../src/commands.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const host = { frames: (made: Error) => stackFrames(tested, made), name: (file: string) => file, exists: () => true };

const video = await resolvedVideo({});

test("an error of the code of a drawing is the error of the drawing", async () => {
  await using _run = await videoRun(await pageEngine());
  const drawing = AulaDrawing(() => {
    throw new Error("no shape");
  });
  const thrown = renderDrawing(video, drawing, { host });
  expect(thrown.diagnostics.map((d) => d.message)).toEqual(["no shape"]);
});
