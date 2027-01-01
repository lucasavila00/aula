// The painter makes no new object for each picture while the video plays: a garbage collection stops the video. The test
// plays a chapter with the real sampler and the painter of the stage on plain fake canvases, and adds the sizes of the
// objects that V8 made for it, also of those that a garbage collection removed.

import { type HeapProfiler, Session } from "node:inspector/promises";

import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
import { readChapter, renderChapter, videoRun } from "@beff/aula/commands";
import { getSamplerMemoized, type SceneFile } from "aula-engine";
import { expect, test } from "vitest";
import { resolvedVideo, textOf } from "@beff/aula/test";
import { estimateNarration, fileAsset, pageEngine } from "aula-engine/test";

import { photoHost } from "../fixtures/photo.ts";
import { fitOf } from "../../src/render/paint.ts";
import { type hiddenCanvas, stagePainter } from "../../src/render/stage.ts";

/** The most bytes for each picture. The painter has 110, or up to 340 while V8 has not compiled all of it. A painter that
 * makes the records of its blends again for each picture has 440 or more with 4 strips. */
const MOST = 400;
/** The most with a light and a focus. The painter has 3,400 to 5,000. A painter that puts the points of a lit shape in a
 * list has 5,880 or more. */
const MOST_WITH_EFFECTS = 5700;
/** The pictures before each measured play, while V8 compiles the painter on another thread. */
const WARM_UP = 12_000;
/** The pictures of a measured play, at equal steps of the chapter. They are few, because the sampler records each object. */
const MEASURED = 40;
/** The size of a number that V8 puts in an object of its own. Each other object is larger. Code that is not compiled yet
 * does this for each number with decimals. On a busy computer, the thread that compiles is late, and these numbers are then
 * up to 6,000 bytes for each picture. They say nothing about the painter, so the test does not count them. */
const BOXED_NUMBER = 16;

/** The profile of V8 with a sample for each object. `@types/node` does not have `samples`. */
type Profile = HeapProfiler.SamplingHeapProfile & { samples: readonly { size: number }[] };

/** The sizes of all the objects that V8 makes from now until the end of the scope, without the numbers. */
async function heapSampling() {
  const session = new Session();
  session.connect();
  await session.post("HeapProfiler.startSampling", {
    // Each object is a sample.
    samplingInterval: 1,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  });
  return {
    /** The bytes until now. */
    bytes: async (): Promise<number> => {
      const { profile } = await session.post("HeapProfiler.getSamplingProfile");
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the types of Node do not have `samples`
      return (profile as Profile).samples.reduce(
        (bytes, { size }) => (size === BOXED_NUMBER ? bytes : bytes + size),
        0,
      );
    },
    [Symbol.asyncDispose]: async (): Promise<void> => {
      await session.post("HeapProfiler.stopSampling");
      session.disconnect();
    },
  };
}

const tested = await pageEngine();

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
  const project = await resolvedVideo({ title: "Move", chapters: [chapter] });
  const read = readChapter(project, 1, { host: photoHost });
  if (read.value == null) throw new Error("chapter 1 did not read");
  const narration = estimateNarration(tested, project, [textOf(project, 0), read.value], 1);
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
      const play = (pictures: number): void => {
        for (let k = 0; k < pictures; k++) {
          const seconds = (info.seconds * k) / pictures;
          paintStage(context, sampler.frame(seconds, seconds, "world"), scene, fit);
        }
      };
      const plays: number[] = [];
      for (let k = 0; k < 3; k++) {
        // The compiled painter makes fewer objects. The start of the sampler can stop the compiled code.
        play(WARM_UP);
        await using sampling = await heapSampling();
        play(MEASURED);
        plays.push((await sampling.bytes()) / MEASURED);
      }
      expect(Math.min(...plays), `${String(strips)} strips`).toBeLessThan(most);
    }
    // The chapter has a shape that changes, and pictures that blend two levels.
    expect(counter.calls.path).toBeGreaterThan(counter.calls.blend);
    expect(counter.calls.blend).toBeGreaterThan(0);
  },
);
