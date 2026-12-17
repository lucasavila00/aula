import { readFile } from "node:fs/promises";
import { m, renderScene, videoRun } from "@beff/aula";
import { type FrameCommands, OP, type SceneInfo, sceneInfo } from "aula-engine";
import { compileSampler } from "aula-engine/capability";
import { expect, test } from "vitest";

import {
  type ContextLike,
  fitOf,
  paint,
  type PaintedScene,
  type PathLike,
  type Tools,
} from "../../src/render/paint.ts";
import { nodeEngine } from "@beff/aula/node";

/** A path that records its calls. */
class Path implements PathLike {
  calls: string[] = [];
  moveTo(x: number, y: number): void {
    this.calls.push(`M ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  bezierCurveTo(): void {
    this.calls.push("C");
  }
  closePath(): void {
    this.calls.push("Z");
  }
}

/** A context that records what it paints. */
function context() {
  const painted: string[] = [];
  const ctx: ContextLike<Path, string> = {
    setTransform: () => undefined,
    fillStyle: "",
    strokeStyle: "",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    imageSmoothingQuality: "low",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    miterLimit: 10,
    fillRect: () => painted.push(`clear ${String(ctx.fillStyle)}`),
    clearRect: () => painted.push("clear"),
    fill: (path, rule) => painted.push(`fill ${String(ctx.fillStyle)} ${rule} ${String(path.calls.length)}`),
    stroke: () => painted.push(`stroke ${String(ctx.strokeStyle)} ${ctx.lineCap} ${ctx.globalAlpha.toFixed(2)}`),
    drawImage: (image: string) =>
      painted.push(`picture ${image} ${ctx.globalCompositeOperation} ${ctx.globalAlpha.toFixed(2)}`),
  };
  return { ctx, painted };
}

test("the painter clears the frame, then strokes a circle that fades in, and keeps its path", async () => {
  await using opened = await videoRun(await nodeEngine());
  const run = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1, color: m.RED })), { runTime: 1 });
  }, {});
  using sampler = (await compileSampler((url) => readFile(url))).load(run.scene);
  const info = sceneInfo(run.scene);
  const scene: PaintedScene<Path, string> = { info, paths: new Map(), textures: [] };
  const fit = fitOf(info.width, info.height, 1280, 720);
  expect(fit.scale).toBeCloseTo(1280 / 854);
  const made: Path[] = [];
  const newPath = (): Path => {
    const path = new Path();
    made.push(path);
    return path;
  };
  const { ctx, painted } = context();
  const tools: Tools<Path, string> = { newPath, pick: () => 0, scratch: () => ({ context: ctx, image: "scratch" }) };
  paint(ctx, sampler.frame(30, 30), scene, fit, tools);
  expect(painted[0]).toBe("clear rgb(0 0 0)");
  expect(painted[1]).toMatch(/^stroke rgb\(252 98 85\) butt 0\.[3-7]\d$/);
  // A circle: one closed path of cubics.
  const path = made[0];
  expect(path?.calls[0]).toMatch(/^M /);
  expect(path?.calls.at(-1)).toBe("Z");
  // The last frame: the circle is opaque, and its path is the kept one when it is the same key.
  const before = made.length;
  paint(ctx, sampler.frame(59, 59), scene, fit, tools);
  paint(ctx, sampler.frame(59, 59), scene, fit, tools);
  expect(painted.at(-1)).toMatch(/ 1\.00$/);
  expect(made.length - before).toBeLessThanOrEqual(1);
});

/** The commands of one frame: the clear, then picture 0 drawn with `transform` at `opacity`. */
function pictureFrame(transform: number[], opacity: number): FrameCommands {
  const words = new Uint32Array(4 + 9);
  const floats = new Float32Array(words.buffer);
  words[0] = OP.CLEAR;
  words[4] = OP.PICTURE;
  words[5] = 0;
  floats.set(transform, 6);
  floats[12] = opacity;
  return { words, floats, commands: 0, length: words.length, geometry: 0, geometryLength: 0 };
}

test("a picture draws the level at its size, or blends the two levels around it, as the export picks them", async () => {
  await using run = await videoRun(await nodeEngine());
  const module = await compileSampler((url) => readFile(url));
  const info: SceneInfo = {
    width: 854,
    height: 480,
    frames: 1,
    background: [0, 0, 0],
    words: new Uint32Array(0),
    floats: new Float32Array(0),
    outlines: new Uint32Array(0),
    pictures: [{ mime: "image/svg+xml", width: 80, height: 40, bytes: new Uint8Array(0) }],
  };
  // A texture of 480×240 pixels: 9 levels, down to 2×1, then 1×1.
  const levels = Array.from({ length: 10 }, (_, l) => `level${String(l)}`);
  const scene: PaintedScene<Path, string> = { info, paths: new Map(), textures: [{ levels, width: 480, height: 240 }] };
  const fit = fitOf(854, 480, 854, 480);
  const main = context();
  const scratch = context();
  const tools: Tools<Path, string> = {
    newPath: () => new Path(),
    pick: (...args) => module.pick(...args),
    scratch: () => ({ context: scratch.ctx, image: "scratch" }),
  };
  const draw = (scale: number, opacity: number): { main: string[]; scratch: string[] } => {
    main.painted.length = 0;
    scratch.painted.length = 0;
    paint(main.ctx, pictureFrame([scale, 0, 0, scale, 100, 100], opacity), scene, fit, tools);
    return {
      main: main.painted.filter((p) => p.startsWith("picture")),
      scratch: scratch.painted.filter((p) => p.startsWith("picture")),
    };
  };
  // At the size of the texture (scale 6: 480 pixels across), and larger: level 0, never upscaled.
  expect(draw(6, 0.5)).toEqual({ main: ["picture level0 source-over 0.50"], scratch: [] });
  expect(draw(9, 1)).toEqual({ main: ["picture level0 source-over 1.00"], scratch: [] });
  // At half: level 1 only.
  expect(draw(3, 1)).toEqual({ main: ["picture level1 source-over 1.00"], scratch: [] });
  // At a third: log2(3) = 1.58, so 42 % of level 1 and 58 % of level 2, then the opacity.
  expect(draw(2, 0.5)).toEqual({
    main: ["picture scratch source-over 0.50"],
    scratch: ["picture level1 source-over 0.42", "picture level2 lighter 0.58"],
  });
});
