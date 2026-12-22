// The golden frames of the export (#925): a few frames of the fixtures, drawn by the renderer of
// `aula export` (crates/aula-render, vello_cpu), compared pixel by pixel with the committed PNG
// files of fixtures/golden-frames/. The export is the same on every run, so each pixel must be
// the same: a change that moves a shape, drops a glyph, changes a colour or breaks the camera
// fails here.
//
// fixtures/golden-frames/frames.json lists the frames: the example, the chapter (0 is the title
// card) and the frame (60 a second). Each chapter is drawn on the clock of the fast narrator of
// the web tests (packages/web-tests/fast-narrator.ts): word i of a cue starts at 0.3·i seconds.
// So packages/web-tests/tests/golden.spec.ts shows the same frames in the web player, and
// compares them with these files.
//
// The frames are 427×240 (half of 854×480), so the files stay small. A failed frame writes its
// actual picture, the expected one and a diff (the changed pixels in red) to
// test-results/golden-frames/, and CI keeps them. `pnpm golden:update` writes the files again
// (packages/web-tests/README.md).

import { readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { renderChapter, videoRun } from "@beff/aula";
import { narrationScript, type AssetsCapability, type RunStorageCapability } from "aula-engine";
import { timeChapter, type Timing } from "aula-voice";
import { texts } from "aula-video";
import type { FsCapability } from "aula-voice/node";
import { fixtureVideo } from "./repository-video.ts";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { getRendererMemoized } from "../src/renderer.ts";
import { testFs } from "./fixtures/capabilities.ts";
import { type Bitmap, decodePng, encodePng } from "./png.ts";
import { nodeEngine } from "@beff/aula/node";
import type { RepositoryModulesCapability } from "../src/capabilities.ts";
import { nodeModules } from "../src/node-modules.ts";

/** The root bag of a test. */
const tested = await nodeEngine();
const render = await getRendererMemoized(tested);

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const GOLDEN = fileURLToPath(new URL("fixtures/golden-frames/", import.meta.url));
const RESULTS = path.join(ROOT, "test-results/golden-frames");
const capabilities = Capabilities.create<
  AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability
>({
  ...tested,
  fs: testFs,
  repositoryModules: nodeModules,
});

/** `AULA_GOLDEN=update` writes the files again instead of comparing. */
const UPDATE = process.env["AULA_GOLDEN"] === "update";

/** The size of a golden frame: half of the 854×480 frame of the scene. */
const WIDTH = 427;
const HEIGHT = 240;

/** One golden frame. */
interface Golden {
  /** The name of its file: `<name>.png`. */
  name: string;
  /** The folder of the example in fixtures/. */
  example: string;
  /** The chapter: 0 is the title card. */
  chapter: number;
  /** The frame of the chapter's scene. */
  frame: number;
  /** What the frame shows. */
  shows: string;
}

const isGolden = (value: unknown): value is Golden =>
  typeof value === "object" &&
  value != null &&
  "name" in value &&
  typeof value.name === "string" &&
  "example" in value &&
  typeof value.example === "string" &&
  "chapter" in value &&
  typeof value.chapter === "number" &&
  "frame" in value &&
  typeof value.frame === "number";

const listed: unknown = JSON.parse(readFileSync(path.join(GOLDEN, "frames.json"), "utf8"));
if (!Array.isArray(listed) || !listed.every(isGolden)) throw new Error("frames.json is not a list of golden frames");
const FRAMES: Golden[] = listed;

/** The clock of a cue from the fast narrator of the web tests (fast-narrator.ts). */
const clock = (words: readonly string[]): Timing => ({
  samples: Math.round(24_000 * 0.3 * Math.max(1, words.length)),
  sampleRate: 24_000,
  words: Uint32Array.from({ length: words.length }, (_, i) => i * 7200),
});

/** The scene of chapter `chapter` of the example `example`, on the clock of the fast narrator. */
async function sceneOf(example: string, chapter: number): Promise<Uint8Array> {
  const loaded = await fixtureVideo(capabilities, ROOT, path.join(ROOT, "fixtures"), example);
  const project = loaded.video;
  const disk = loaded.host;
  const cues = narrationScript(tested, project, texts(project, disk))[chapter] ?? [];
  const narration = timeChapter(
    tested,
    cues,
    cues.map((cue) => clock(cue.words)),
  );
  const drawn = renderChapter(project, chapter, { voice: "aula/george", host: disk, narration });
  if (drawn.value == null) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
  return drawn.value.scene;
}

/** The golden frame `golden`, drawn by the export's renderer at WIDTH×HEIGHT. */
async function draw(golden: Golden): Promise<Bitmap> {
  const player = render.Player.load(await sceneOf(golden.example, golden.chapter));
  expect(golden.frame, "the frame is in the scene").toBeLessThan(player.frames());
  return { width: WIDTH, height: HEIGHT, rgba: player.rgba(golden.frame, WIDTH, HEIGHT, undefined) };
}

/** The pixels where `actual` and `expected` differ in a channel by more than `threshold`: in red,
 * on the expected picture made dim and grey. */
function diff(actual: Bitmap, expected: Bitmap, threshold: number): { image: Bitmap; count: number } {
  const rgba = new Uint8Array(actual.width * actual.height * 4);
  let count = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    let changed = false;
    for (let k = 0; k < 3; k++)
      if (Math.abs((actual.rgba[i + k] ?? 0) - (expected.rgba[i + k] ?? 0)) > threshold) changed = true;
    const grey = ((expected.rgba[i] ?? 0) + (expected.rgba[i + 1] ?? 0) + (expected.rgba[i + 2] ?? 0)) / 12;
    if (changed) count++;
    rgba.set(changed ? [255, 0, 0, 255] : [grey, grey, grey, 255], i);
  }
  return { image: { width: actual.width, height: actual.height, rgba }, count };
}

test.skipIf(UPDATE)("frames.json lists each golden file, and each golden file is listed", async () => {
  await using _run = await videoRun(await nodeEngine());
  const files = (await fs.readdir(GOLDEN)).filter((f) => f.endsWith(".png")).toSorted();
  expect(files).toEqual(FRAMES.map((g) => `${g.name}.png`).toSorted());
});

test.each(FRAMES)("the export draws the golden frame $name: $shows", { timeout: 120_000 }, async (golden) => {
  await using _run = await videoRun(await nodeEngine());
  const file = path.join(GOLDEN, `${golden.name}.png`);
  const actual = await draw(golden);
  if (UPDATE) {
    await fs.writeFile(file, encodePng(actual));
    return;
  }
  const expected = decodePng(await fs.readFile(file));
  expect([expected.width, expected.height]).toEqual([WIDTH, HEIGHT]);
  // The export is the same on every run: no pixel may change.
  const { image, count } = diff(actual, expected, 0);
  if (count > 0) {
    await fs.mkdir(RESULTS, { recursive: true });
    await fs.writeFile(path.join(RESULTS, `${golden.name}-actual.png`), encodePng(actual));
    await fs.writeFile(path.join(RESULTS, `${golden.name}-expected.png`), encodePng(expected));
    await fs.writeFile(path.join(RESULTS, `${golden.name}-diff.png`), encodePng(image));
  }
  expect(count, `pixels that changed (see ${path.relative(ROOT, RESULTS)}/${golden.name}-diff.png)`).toBe(0);
});
