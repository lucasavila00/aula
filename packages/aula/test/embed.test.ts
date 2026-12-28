// The `embed` item: what `readChapter` and `timeline` say of it, with the files that the host
// gives.
import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "vitest";

import { fileAsset, type Host, stackFrames } from "aula-engine";
import {
  AulaChapter,
  embed,
  paragraph,
  readChapter,
  say,
  show,
  type TimelineItem,
  type ThemePart,
  videoRun,
} from "../src/index.ts";
import { resolvedVideo } from "./test-inputs.ts";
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
    noticeColor: "#888888",
    headingSize: 52,
    kickerSize: 20,
    noticeSize: 16,
  },
};

const FIXTURE = new URL("../../../fixtures/embed-clip/", import.meta.url);
const example = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, FIXTURE)));

/** The files of the host, by their names. */
const files = new Map<string, Uint8Array>([
  ["clips/demo.mp4", example("clips/demo.mp4")],
  ["samples/tone.wav", example("samples/tone.wav")],
  ["samples/tone.png", example("samples/tone.png")],
  ["clips/cut.mp4", new Uint8Array(8)],
  ["notes.txt", new TextEncoder().encode("not a clip")],
]);

const host: Host = {
  frames: (made: Error) => stackFrames(tested, made),
  // A frame's file is an absolute path; a file of `files` keeps its name.
  name: (file) => (file.startsWith("/") ? path.basename(file) : file),
  exists: () => true,
  media: (file) => {
    const found = [...files].find(([name]) => file === name || file.endsWith(`/${name}`));
    return found == null
      ? undefined
      : {
          size: found[1].length,
          read: () => {
            throw new Error(`the engine read the clip ${file}`);
          },
        };
  },
  clips: {
    clip: (file) =>
      file === "clips/cut.mp4"
        ? {
            _tag: "Left",
            left: { severity: "error", code: "asset-file", message: "a cut file", stack: [], related: [] },
          }
        : { _tag: "Right", right: { kind: file.endsWith(".mp4") ? "video" : "sound", seconds: 2 } },
    clipImage: () => ({ _tag: "Right", right: null }),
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
  const chapter = AulaChapter({
    id: "timeline",
    heading: say`Timeline`,
    metaphor: "a sheet",
    ambientMotion: "off",
    timeline,
  });
  const project = await resolvedVideo({ title: "Timeline", theme, chapters: [chapter] });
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
  expect(await diagnostics(clipRows("clips/cut.mp4"))).toEqual([`error ${String(CLIP_LINE)}: a cut file`]);
  expect(await diagnostics(clipRows("samples/tone.png"))).toEqual([
    `error ${String(CLIP_LINE)}: embed: "samples/tone.png" is not a clip: MP4 or WebM video, WAV or MP3 sound`,
  ]);
});

test("an embed with no say before it, or a second embed after one say, is an error", async () => {
  await using _run = await videoRun(await pageEngine());
  const beforeSayLine = here() + 1;
  expect(await diagnostics(() => [paragraph({}, {}), embed`a clip`(file("clips/demo.mp4")), say`Late.`])).toEqual([
    `error ${String(beforeSayLine)}: embed: called before the first say of its paragraph`,
  ]);
  const duplicateLine = here() + 5;
  const duplicate = await diagnostics(() => [
    paragraph({}, {}),
    say`A clip plays.`,
    embed`a clip`(file("clips/demo.mp4")),
    embed`a clip again`(file("clips/demo.mp4")),
  ]);
  expect(duplicate).toEqual([`error ${String(duplicateLine)}: embed: the say above already has an embed`]);
  const showLine = here() + 5;
  const afterEmbed = await diagnostics(() => [
    paragraph({}, {}),
    say`A clip plays.`,
    embed`a clip`(file("clips/demo.mp4")),
    show`a note``25%`(() => undefined),
  ]);
  expect(afterEmbed).toEqual([`error ${String(showLine)}: show: the say above has an embed`]);
});
