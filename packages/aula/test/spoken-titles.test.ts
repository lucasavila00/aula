// The title and the headings take a `say` (#499): the cards and the script show the written text,
// and the narrator speaks the reading of each `pronounce`.
import path from "node:path";

import { expect, test } from "vitest";

import {
  checkChapter,
  AulaChapter,
  AulaVideo,
  m,
  paragraph,
  pronounce,
  readChapter,
  say,
  show,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import type { Card } from "../src/engine.ts";
import { diagnosticOf, runUserCode, scriptMarkdown, stackFrames, videoText } from "aula-engine";
import { type ThemePart } from "../src/index.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The line of the call to `here`, in this file. */
const here = (): number => stackFrames(tested, new Error("here"))[1]?.line ?? 0;

const theme: ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 20,
    dockedSize: 24,
    numberSize: 16,
  },
};

/** Diagnostics name this file by its base name. */
const host = {
  frames: (made: Error) => stackFrames(tested, made),
  name: (file: string) => path.basename(file),
  exists: () => true,
};

const timeline = () => [paragraph({}, {}), say`The pipes are old.`, show`a hold``25%`];

/** The text of a one-chapter project, and what the narrator gets of it. */
async function written(chapter: AulaChapter, title: Parameters<typeof AulaVideo>[0]["title"]) {
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      title,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics).toEqual([]);
  const text = read.value;
  if (text == null) throw new Error("the chapter did not read");
  return { project, text, video: videoText(project, [text], host) };
}

test("a title and a heading with pronounce show the written text and keep the reading, at the line of their say", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = here() + 1;
  const title = say`The ${pronounce("GB", { say: "Great Britain" })} story`;
  const heading = say`Why ${pronounce("lead", { say: "led" })} pipes failed`;
  const chapter = AulaChapter({
    id: "why-lead-pipes-failed",
    heading,
    metaphor: "a pipe under a street",
    ambientMotion: "off",
    timeline,
  });
  const { project, text, video } = await written(chapter, title);
  expect(project.title).toBe("The GB story");
  expect(chapter.heading).toBe("Why lead pipes failed");
  expect(text.heading).toBe("Why lead pipes failed");
  expect(scriptMarkdown(tested, project.title, [text])).toContain("# The GB story\n");
  expect(scriptMarkdown(tested, project.title, [text])).toContain("## Why lead pipes failed\n");
  // The narrator gets the readings.
  expect(video.title).toMatchObject({
    place: { file: "spoken-titles.test.ts", line },
    parts: [{ text: "The " }, { text: "GB", say: "Great Britain" }, { text: " story" }],
  });
  expect(video.chapters[0]).toMatchObject({
    place: { file: "spoken-titles.test.ts", line: line + 1 },
    headingParts: [{ text: "Why " }, { text: "lead", say: "led" }, { text: " pipes failed" }],
  });
});

test("the title card and the chapter card draw the written text", async () => {
  await using _run = await videoRun(await pageEngine());
  const drawn: string[] = [];
  const card: Card = (_s, heading) => {
    drawn.push(heading.title);
  };
  const chapter = AulaChapter({
    id: "why-lead-pipes-failed",
    heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed`,
    metaphor: "a pipe",
    ambientMotion: "off",
    timeline,
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      title: say`The ${pronounce("GB", { say: "Great Britain" })} story`,
      theme: m.mergeTheme(theme, { picture: { card } }),
      chapters: [lazy(chapter)],
    }),
  );
  expect(checkChapter(project, 0, { host }).diagnostics).toEqual([]);
  expect(checkChapter(project, 1, { host }).diagnostics).toEqual([]);
  expect(drawn).toEqual(["The GB story", "Why lead pipes failed"]);
});

test("a say with no pronounce is one part with no reading", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "summary",
    heading: say`Summary`,
    metaphor: "a sheet",
    ambientMotion: "off",
    timeline,
  });
  const { video } = await written(chapter, say`Pipes`);
  expect(video.title.parts).toEqual([{ text: "Pipes" }]);
  expect(video.chapters[0]?.headingParts).toEqual([{ text: "Summary" }]);
});

test("a title or a heading that is not a say does not compile, and is an error with the fix", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      // @ts-expect-error A show is not a title.
      title: show`a note``25%`,
      chapters: [],
    }),
  ).toThrow("AulaVideo: write title: say`…`");
  expect(() =>
    AulaChapter({
      id: "paragraph",
      // @ts-expect-error A paragraph is not a heading.
      heading: paragraph({}, {}),
      metaphor: "a sheet",
      ambientMotion: "off",
      timeline,
    }),
  ).toThrow("AulaChapter: write heading: say`…`");
});

test("a plain string title or heading is an error at the line of its call, with the fix", async () => {
  await using _run = await videoRun(await pageEngine());
  let titleLine = 0;
  const title = diagnosticOfCall(() => {
    titleLine = here() + 1;
    return AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      // @ts-expect-error A title is a say.
      title: "Pipes",
      chapters: [],
    });
  });
  let headingLine = 0;
  const heading = diagnosticOfCall(() => {
    headingLine = here() + 2;
    // @ts-expect-error A heading is a say.
    return AulaChapter({ id: "summary", heading: "Summary", metaphor: "a sheet", ambientMotion: "off", timeline });
  });
  expect([title, heading].map((d) => [d.code, d.message, d.hint, d.location?.file, d.location?.line])).toEqual([
    [
      "api-error",
      "AulaVideo: write title: say`…`, not a string",
      "title: say`Pipes`",
      "spoken-titles.test.ts",
      titleLine,
    ],
    [
      "api-error",
      "AulaChapter: write heading: say`…`, not a string",
      "heading: say`Summary`",
      "spoken-titles.test.ts",
      headingLine,
    ],
  ]);
});

/** The diagnostic of the error that `run` throws. It is at the end of the file, so the lines
 * that the tests above name do not move. */
function diagnosticOfCall(run: () => unknown) {
  const thrown = runUserCode(run);
  return diagnosticOf(tested, thrown._tag === "Left" ? thrown.left : undefined, "", host);
}
