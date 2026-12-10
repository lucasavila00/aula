// The `embed` row: what `readChapter` and `timeline` say of it, with the files that the host
// gives.
import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "vitest";

import { AulaChapter, AulaVideo, embed, paragraph, readChapter, say, show, type Row } from "./index.ts";
import { type Host, v8Frames } from "./run.ts";
import { type ThemePart } from "./text.ts";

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

const EXAMPLE = new URL("../../../examples/embed-clip/", import.meta.url);
const example = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, EXAMPLE)));

/** The files of the video folder, by their paths from it. */
const files = new Map<string, Uint8Array>([
  ["clips/demo.mp4", example("clips/demo.mp4")],
  ["samples/tone.wav", example("samples/tone.wav")],
  ["samples/tone.png", example("samples/tone.png")],
  ["notes.txt", new TextEncoder().encode("not a clip")],
]);

const host: Host = {
  frames: v8Frames,
  name: (file) => path.basename(file),
  exists: () => true,
  media: (file) => {
    const found = [...files].find(([name]) => file === name || file.endsWith(`/${name}`));
    return found === undefined ? undefined : { size: found[1].length, read: () => found[1] };
  },
};

/** The rows of a say and an embed of the file `given`. */
const clipRows = (given: string, options?: { image: string }) => () => [
  paragraph(),
  say`A clip plays.`,
  embed`a clip`(given, options),
];

/** Reads a one-chapter project with these rows: its diagnostics as `severity line: message`. */
function diagnostics(rows: () => Row[]): string[] {
  const chapter = AulaChapter({ id: "rows", heading: say`Rows`, metaphor: "a sheet", camera: "off", rows });
  const project = AulaVideo({ id: "rows", music: false, title: say`Rows`, theme, chapters: [chapter] });
  const result = readChapter(project, 1, { host });
  return result.diagnostics.map((d) => `${d.severity} ${String(d.location?.line)}: ${d.message}`);
}

test("a clip after a say is read with its length, and a sound with a picture or alone is read", () => {
  expect(
    diagnostics(() => [
      paragraph(),
      say`A video plays.`,
      embed`a test pattern`("clips/demo.mp4"),
      say`A sound plays over a picture.`,
      embed`a green picture`("samples/tone.wav", { image: "samples/tone.png" }),
    ]),
  ).toEqual([]);
});

test("a file that is not in the video folder, or that is not a clip, is an error at the embed line", () => {
  expect(diagnostics(clipRows("clips/missing.mp4"))).toMatchInlineSnapshot(`
    [
      "error 50: embed: no file "clips/missing.mp4" (looked for clips/missing.mp4: a path starts at the folder of the file that has the call)",
    ]
  `);
  expect(diagnostics(clipRows("../outside.mp4"))).toMatchInlineSnapshot(`
    [
      "error 50: embed: "../outside.mp4" leaves its owner root, the root folder",
    ]
  `);
  expect(diagnostics(clipRows("https://example.com/a.mp4"))).toMatchInlineSnapshot(`
    [
      "error 50: embed: "https://example.com/a.mp4" is a URL: aula plays files of the video and of its packages",
    ]
  `);
  expect(diagnostics(clipRows("notes.txt"))).toMatchInlineSnapshot(`
    [
      "error 50: embed: "notes.txt" is not a file that aula loads (notes.txt)",
    ]
  `);
  expect(diagnostics(clipRows("clips/demo.mp4", { image: "samples/tone.png" }))).toMatchInlineSnapshot(`
    [
      "error 50: embed: "clips/demo.mp4" is a video, which has its own picture: leave out { image }",
    ]
  `);
  expect(diagnostics(clipRows("samples/tone.png"))).toMatchInlineSnapshot(`
    [
      "error 50: embed: "samples/tone.png" is not a clip: MP4 or WebM video, WAV or MP3 sound",
    ]
  `);
});

test("an embed with no say before it, or a second embed after one say, is an error", () => {
  expect(diagnostics(() => [paragraph(), embed`a clip`("clips/demo.mp4"), say`Late.`])).toMatchInlineSnapshot(`
    [
      "error 107: embed: called before the first say of its paragraph",
    ]
  `);
  expect(
    diagnostics(() => [
      paragraph(),
      say`A clip plays.`,
      embed`a clip`("clips/demo.mp4"),
      embed`a clip again`("clips/demo.mp4"),
    ]),
  ).toMatchInlineSnapshot(`
    [
      "error 117: embed: the say above already has an embed",
    ]
  `);
  expect(
    diagnostics(() => [
      paragraph(),
      say`A clip plays.`,
      embed`a clip`("clips/demo.mp4"),
      show`a note``25%`(() => undefined),
    ]),
  ).toMatchInlineSnapshot(`
    [
      "error 129: show: the say above has an embed",
    ]
  `);
});
