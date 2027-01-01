// The narrator speaks the title of a video and does not read the heading of a chapter: the heading is a plain text, and its
// card shows it.
import path from "node:path";

import { expect, test } from "vitest";

import { AulaChapter, m, paragraph, say, show } from "../src/index.ts";
import { checkChapter, readChapter, videoRun } from "../src/commands.ts";
import type { Card } from "../src/engine.ts";
import { diagnosticOf, runUserCode, stackFrames, videoText } from "aula-engine";
import { resolvedVideo, theme } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The line of the call to `here`, in this file. */
const here = (): number => stackFrames(tested, new Error("here"))[1]?.line ?? 0;

/** Diagnostics name this file by its base name. */
const host = {
  frames: (made: Error) => stackFrames(tested, made),
  name: (file: string) => path.basename(file),
  exists: () => true,
};

const timeline = () => [paragraph({}, {}), say`The pipes are old.`, show`a hold``25%`];

test("the heading is the text of the card and of the script, at the line of its chapter", async () => {
  await using _run = await videoRun(await pageEngine());
  const drawn: string[] = [];
  const card: Card = (_s, heading) => {
    drawn.push(heading.title);
  };
  const line = here() + 1;
  const chapter = AulaChapter({
    id: "why-lead-pipes-failed",
    heading: "Why lead pipes failed",
    metaphor: "a pipe under a street",
    ambientMotion: "off",
    timeline,
  });
  const project = await resolvedVideo({
    title: "The GB story",
    theme: m.mergeTheme(theme, { picture: { card } }),
    chapters: [chapter],
  });
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics).toEqual([]);
  if (read.value == null) throw new Error("the chapter did not read");
  const video = videoText(project, [read.value], host);
  expect(video.title).toMatchObject({ place: { file: "aula.json", line: 1 }, parts: [{ text: "The GB story" }] });
  expect(video.chapters[0]).toMatchObject({
    place: { file: "spoken-titles.test.ts", line },
    heading: "Why lead pipes failed",
  });
  expect(checkChapter(project, 0, { host }).diagnostics).toEqual([]);
  expect(checkChapter(project, 1, { host }).diagnostics).toEqual([]);
  expect(drawn).toEqual(["The GB story", "Why lead pipes failed"]);
});

test("a say in heading does not compile, and is an error at the line of its chapter with the fix", async () => {
  await using _run = await videoRun(await pageEngine());
  let line = 0;
  const thrown = runUserCode(() => {
    line = here() + 2;
    // @ts-expect-error The narrator does not read a heading, so it is no say.
    return AulaChapter({ id: "summary", heading: say`Summary`, metaphor: "a sheet", ambientMotion: "off", timeline });
  });
  const found = diagnosticOf(tested, thrown._tag === "Left" ? thrown.left : undefined, "", host);
  expect([found.code, found.hint, found.location?.file, found.location?.line]).toEqual([
    "api-error",
    'give the chapter a heading: heading: "Double the side"',
    "spoken-titles.test.ts",
    line,
  ]);
});
