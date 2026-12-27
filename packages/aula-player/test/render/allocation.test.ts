// The painter makes no new object for each picture while the video plays: a garbage collection stops the video. The test
// plays a chapter with the real sampler and the painter of the stage on plain fake canvases, and reads the bytes that
// V8 gave to the program. A garbage collection does not change that number.

import { readFileSync } from "node:fs";
import v8 from "node:v8";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  videoRun,
} from "@beff/aula";
import { estimateNarration, fileAsset, getSamplerMemoized, type Host, type SceneFile, stackFrames } from "aula-engine";
import { expect, test } from "vitest";
import { lazy, resolvedVideo } from "@beff/aula/test";
import { pageEngine } from "aula-engine/test";

import { fitOf } from "../../src/render/paint.ts";
import { type hiddenCanvas, stagePainter } from "../../src/render/stage.ts";

/** The most bytes for each picture. The painter has 100 to 700, and had 6,000 when it made its paths and its records
 * again for each picture: the limit has much room, and finds only a large mistake. */
const MOST = 3000;
/** The most with a light and a focus. The painter has 3,000 to 10,000, and had 50,000 when it put the points of a lit shape in a
 * list. */
const MOST_WITH_EFFECTS = 20_000;
const FRAMES = 400;

const tested = await pageEngine();

const PHOTO = new Uint8Array(
  readFileSync(new URL("../../../../fixtures/image-scene/pictures/photo.png", import.meta.url)),
);
const photoHost: Host = {
  frames: (made: Error) => stackFrames(tested, made),
  name: (file) => file,
  exists: () => true,
  media: (file) => (file === "photo.png" ? { size: PHOTO.length, read: () => PHOTO } : undefined),
};

/** A scene where all moves at the same time: two pictures that change their size, and a square that changes to a
 * circle. With `effects`, the light and the focus are on the square. */
async function movingScene(effects: boolean): Promise<SceneFile> {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "move",
    heading: say`All moves`,
    metaphor: "a move",
    ambientMotion: "off",
    timeline: () => [
      paragraph({}, {}),
      say`Two photos and a square change at the same time.`,
      show`all moves``25%`((s) => {
        const photos = [m.LEFT, m.RIGHT].map((side) => m.Image(fileAsset("photo.png")).shift(side));
        const square = m.Square();
        s.add(...photos, square);
        if (effects) s.camera.light.set({ area: square });
        if (effects) s.camera.focus.set({ area: square });
        s.play(...photos.map((photo) => photo.animate.scale(0.4)), m.Transform(square, m.Circle()), { runTime: 2 });
      }),
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "move",
      music: false,
      title: say`Move`,
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, { host: photoHost });
  if (read.value == null) throw new Error("chapter 1 did not read");
  const narration = estimateNarration(tested, project, [read.value], 1);
  const drawn = renderChapter(project, 1, { host: photoHost, narration });
  if (drawn.value?.scene == null) throw new Error("chapter 1 did not draw");
  return drawn.value.scene;
}

/** A context that counts its calls and does nothing else. */
class Counter {
  calls = { fill: 0, path: 0, blend: 0 };
  fillStyle = "";
  strokeStyle = "";
  globalAlpha = 1;
  globalCompositeOperation = "source-over";
  imageSmoothingQuality = "low";
  lineWidth = 1;
  lineCap = "butt";
  lineJoin = "miter";
  miterLimit = 10;
  setTransform(): void {}
  moveTo(): void {}
  bezierCurveTo(): void {}
  closePath(): void {}
  beginPath(): void {
    this.calls.path += 1;
  }
  fill(): void {
    this.calls.fill += 1;
  }
  stroke(): void {}
  fillRect(): void {}
  clearRect(): void {}
  save(): void {}
  restore(): void {}
  rect(): void {}
  clip(): void {
    this.calls.blend += 1;
  }
  drawImage(): void {}
}

const counter = new Counter();
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake of the context subset that the painter uses
const context = counter as unknown as OffscreenCanvasRenderingContext2D;
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake: the painter only gives it to `drawImage`
const image = {} as OffscreenCanvas;
const hidden: typeof hiddenCanvas = () => {
  const made = { context, image };
  return () => made;
};

test.each([
  { effects: false, most: MOST },
  { effects: true, most: MOST_WITH_EFFECTS },
])(
  "the painter makes few objects for a picture of a video that plays, with effects: $effects",
  async ({ effects, most }) => {
    const module = await getSamplerMemoized(tested);
    using sampler = module.load(await movingScene(effects));
    const { info } = sampler;
    // The pictures have five levels, as those of the player.
    const textures = info.pictures.map(() => ({
      levels: Array.from({ length: 5 }, () => image),
      width: 1024,
      height: 1024,
    }));
    const scene = { info, paths: new Map<number, Path2D>(), textures };
    const fit = fitOf(info.width, info.height, 3840, 2160);
    for (const strips of [1, 4]) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake: the painter gives it back to the context
      const tools = { newPath: () => new Counter() as unknown as Path2D, pick: module.pick.bind(module) };
      const paintStage = stagePainter((3840 * 2160) / strips, tools, hidden);
      const play = (): number => {
        const before = v8.getHeapStatistics().total_allocated_bytes;
        for (let k = 0; k < FRAMES; k++) {
          const seconds = (info.seconds * k) / FRAMES;
          paintStage(context, sampler.frame(seconds, seconds), scene, fit, null);
        }
        return (v8.getHeapStatistics().total_allocated_bytes - before) / FRAMES;
      };
      // V8 compiles the painter while it plays, so some plays allocate more.
      const plays = Array.from({ length: 20 }, play);
      expect(Math.min(...plays), `${String(strips)} strips`).toBeLessThan(most);
    }
    // The chapter has a shape that changes, and pictures that blend two levels.
    expect(counter.calls.path).toBeGreaterThan(counter.calls.blend);
    expect(counter.calls.blend).toBeGreaterThan(0);
  },
);
