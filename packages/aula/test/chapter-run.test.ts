// The runs of a chapter (`chapter-run.ts`): the diagnostic of an error that the code of a chapter
// throws names the video and the chapter.
import { expect, test } from "vitest";

import { AulaChapter, AulaThumbnail, AulaVideo, m, checkChapter, readChapter, say, videoRun } from "../src/index.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { nodeEngine } from "../src/node.ts";

test("a timeline that throws gives a diagnostic that starts with its video and its chapter", async () => {
  await using run = await videoRun(await nodeEngine());
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "course",
      music: false,
      title: say`Course`,
      chapters: [
        lazy(
          AulaChapter({
            id: "setup",
            heading: say`Setup`,
            metaphor: "a draft",
            camera: "off",
            timeline: () => {
              throw new ReferenceError("halfEditedSymbol is not defined");
            },
          }),
        ),
      ],
    }),
  );
  const read = readChapter(project, 1, {});
  expect(read.ok).toBe(false);
  expect(read.diagnostics.map((d) => d.message)).toEqual(["video course, chapter 1: halfEditedSymbol is not defined"]);
  const checked = checkChapter(project, 1, {});
  expect(checked.diagnostics.map((d) => d.message)).toEqual([
    "video course, chapter 1: halfEditedSymbol is not defined",
  ]);
});
