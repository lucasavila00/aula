// The `embed` item: what `readChapter` and `timeline` say of it, with the files that the host
// gives.
import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "vitest";

import { fileAsset, type Host, stackFrames } from "aula-engine";
import {
  AulaChapter,
  AulaVideo,
  m,
  embed,
  paragraph,
  readChapter,
  say,
  show,
  type TimelineItem,
  type ThemePart,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The line of the call to `here`, in this file. */
const here = (): number => {
  const line = new Error("here").stack?.split("\n")[2]?.match(/:(\d+):\d+\)?$/)?.[1];
  return Number(line ?? 0);
};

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

const FIXTURE = new URL("../../../fixtures/embed-clip/", import.meta.url);
const example = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, FIXTURE)));

/** The files of the host, by their names. */
const files = new Map<string, Uint8Array>([
  ["clips/demo.mp4", example("clips/demo.mp4")],
  ["samples/tone.wav", example("samples/tone.wav")],
  ["samples/tone.png", example("samples/tone.png")],
  ["notes.txt", new TextEncoder().encode("not a clip")],
]);

const host: Host = {
  frames: (made: Error) => stackFrames(tested, made),
  // A frame's file is an absolute path; a file of `files` keeps its name.
  name: (file) => (file.startsWith("/") ? path.basename(file) : file),
  exists: () => true,
  media: (file) => {
    const found = [...files].find(([name]) => file === name || file.endsWith(`/${name}`));
    return found == null ? undefined : { size: found[1].length, read: () => found[1] };
  },
};

/** The imported file `name` of the host. */
const file = fileAsset;

/** The timeline of a say and an embed of the file `given`; its embed is at `CLIP_LINE`. */
const clipRows = (given: string, image?: string | null | undefined) => () => [
  paragraph({}, {}),
  say`A clip plays.`,
  embed`a clip`(file(given), image == null ? undefined : { image: file(image) }),
];
const CLIP_LINE = here() - 2;

/** Reads a one-chapter project with these timeline: its diagnostics as `severity line: message`. */
async function diagnostics(timeline: () => TimelineItem[]): Promise<string[]> {
  const chapter = AulaChapter({ id: "timeline", heading: say`Timeline`, metaphor: "a sheet", camera: "off", timeline });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "timeline",
      music: false,
      title: say`Timeline`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  const result = readChapter(project, 1, { host });
  return result.diagnostics.map((d) => `${d.severity} ${String(d.location?.line)}: ${d.message}`);
}

test("a clip after a say is read with its length, and a sound with a picture or alone is read", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await diagnostics(() => [
      paragraph({}, {}),
      say`A video plays.`,
      embed`a test pattern`(file("clips/demo.mp4")),
      say`A sound plays over a picture.`,
      embed`a green picture`(file("samples/tone.wav"), { image: file("samples/tone.png") }),
    ]),
  ).toEqual([]);
});

test("a file that is missing, or that is not a clip, is an error at the embed line", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await diagnostics(clipRows("clips/missing.mp4"))).toEqual([
    `error ${String(CLIP_LINE)}: embed: no file "clips/missing.mp4"`,
  ]);
  expect(await diagnostics(clipRows("notes.txt"))).toEqual([
    `error ${String(CLIP_LINE)}: embed: "notes.txt" is not a clip: MP4 or WebM video, WAV or MP3 sound`,
  ]);
  expect(await diagnostics(clipRows("clips/demo.mp4", "samples/tone.png"))).toEqual([
    `error ${String(CLIP_LINE)}: embed: "clips/demo.mp4" is a video, which has its own picture: leave out { image }`,
  ]);
  expect(await diagnostics(clipRows("samples/tone.png"))).toEqual([
    `error ${String(CLIP_LINE)}: embed: "samples/tone.png" is not a clip: MP4 or WebM video, WAV or MP3 sound`,
  ]);
});

test("an embed with no say before it, or a second embed after one say, is an error", async () => {
  await using _run = await videoRun(await pageEngine());
  const beforeSayLine = here() + 1;
  expect(await diagnostics(() => [paragraph({}, {}), embed`a clip`(file("clips/demo.mp4")), say`Late.`])).toEqual([
    `error ${String(beforeSayLine)}: video timeline, chapter 1: embed: called before the first say of its paragraph`,
  ]);
  const duplicateLine = here() + 5;
  const duplicate = await diagnostics(() => [
    paragraph({}, {}),
    say`A clip plays.`,
    embed`a clip`(file("clips/demo.mp4")),
    embed`a clip again`(file("clips/demo.mp4")),
  ]);
  expect(duplicate).toEqual([
    `error ${String(duplicateLine)}: video timeline, chapter 1: embed: the say above already has an embed`,
  ]);
  const showLine = here() + 5;
  const afterEmbed = await diagnostics(() => [
    paragraph({}, {}),
    say`A clip plays.`,
    embed`a clip`(file("clips/demo.mp4")),
    show`a note``25%`(() => undefined),
  ]);
  expect(afterEmbed).toEqual([
    `error ${String(showLine)}: video timeline, chapter 1: show: the say above has an embed`,
  ]);
});
