// The render task of the player's pool (src/pool/): the page runs each message of render/protocol.ts
// as a `take` task with the affinity "render", so one worker holds the canvas of the stage. That
// worker holds the sampler of each loaded chapter (the core wasm module of crates/aula-sampler,
// @beff/aula-core/sampler) and paints the frame that the page asks for on the canvas, with Canvas
// 2D (paint.ts). The page's thread only asks for the frame to show, so a long frame does not stop
// the controls or the sound.
//
// The worker also makes the textures of the pictures (#896), with the Rust code of the export: when
// a chapter loads, it plans each texture from the scene for the backing size of the canvas (its CSS
// size times the device pixel ratio). Each "texture" task makes one texture with its mip chain, so
// the frames that the page asks for are painted between them (client.ts asks for these tasks while
// a task says that more textures wait). When the backing size grows, it makes again only the
// textures whose planned size is now larger than their level 0; until a new texture is ready,
// frames use the old one. When the backing size gets smaller, it makes nothing: a frame takes a
// smaller level, and never upscales.
//
// The `stills` task paints the stills of a chapter of an article (#1265, still.ts) on canvases of
// its own, with the same sampler module: the page has one.

import { loadSampler, sceneInfo, type SamplerModule, type SceneSampler } from "@beff/aula-core/sampler";

import { fitOf, type Fit, paint, type PaintedScene, type Scratch, type Tools } from "./paint.ts";
import { paintStills, type StillSurface } from "./still.ts";
import type { Rendered, ToRender, TextureMade } from "./protocol.ts";

type Image = ImageBitmap | OffscreenCanvas;

/** A loaded chapter: its sampler and what the painter keeps. */
interface Loaded extends PaintedScene<Path2D, Image> {
  index: number;
  id: number;
  sampler: SceneSampler;
  /** The last frame of the scene. */
  last: number;
  /** The textures made for this scene, the ones made again too. */
  made: number;
  /** False once the chapter is dropped: its textures that are being made are closed. */
  live: boolean;
  /** The planned size of the texture of each picture, for the canvas of the last plan. */
  plans: ({ width: number; height: number } | null)[];
  /** The largest planned size that the texture of each picture serves: its level 0, or no limit
   * for a raster file that gave all its pixels. */
  serves: ({ width: number; height: number } | undefined)[];
}

const chapters = new Map<number, Loaded>();
let canvas: OffscreenCanvas | null = null;
let context: OffscreenCanvasRenderingContext2D | null = null;
/** What shows now, and what was painted last (so a frame is not painted two times). A frame is
 * painted again when its camera frame changes. */
let wanted: { index: number | null; frame: number; camera: number } = { index: null, frame: 0, camera: 0 };
let painted: { index: number | null; frame: number; camera: number; chapter: Loaded | null } | null = null;
/** The milliseconds of each paint (the last 100 000). A benchmark reads them in the worker
 * (`pnpm bench:fps`, as `aulaPaintTimes`). */
const times: number[] = [];
Reflect.set(self, "aulaPaintTimes", times);
/** The sampler, loaded on the first task. */
let sampler: Promise<SamplerModule> | null = null;
/** The chapters with textures to make, in order. */
const planning = new Set<Loaded>();
/** The scratch canvas of the blend of two levels: at the size of the blend that uses it. A canvas
 * that only grew gave other pixels in WebKit: the same frame then had other pixels after a frame
 * with a larger blend (the golden frame picture-zoom after picture-zoom-middle). */
let scratch: Scratch<Path2D, Image> | null = null;

function scratchOf(width: number, height: number): Scratch<Path2D, Image> {
  if (scratch === null || !(scratch.image instanceof OffscreenCanvas)) {
    const image = new OffscreenCanvas(width, height);
    const found = image.getContext("2d");
    if (found === null) throw new Error("the worker has no Canvas 2D");
    scratch = { context: found, image };
  } else if (scratch.image.width !== width || scratch.image.height !== height) {
    scratch.image.width = width;
    scratch.image.height = height;
  }
  return scratch;
}

/** What the painter makes and computes, once the sampler is loaded. */
let tools: Tools<Path2D, Image> | null = null;

/** Paints the wanted frame, when it is not the one on the canvas. */
function draw(): void {
  if (!context || !canvas || !tools) return;
  const chapter = wanted.index === null ? null : (chapters.get(wanted.index) ?? null);
  const frame = chapter ? Math.min(Math.max(Math.round(wanted.frame), 0), chapter.last) : 0;
  const camera = wanted.camera;
  if (painted && painted.chapter === chapter && painted.frame === frame && painted.camera === camera) return;
  painted = { index: wanted.index, frame, camera, chapter };
  if (!chapter) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const start = performance.now();
  const fit: Fit = fitOf(chapter.info.width, chapter.info.height, canvas.width, canvas.height);
  paint(context, chapter.sampler.frame(frame, camera), chapter, fit, tools);
  if (times.length >= 100_000) times.splice(0, 50_000);
  times.push(performance.now() - start);
}

/** Frees chapter `index`. */
function drop(index: number): void {
  const old = chapters.get(index);
  if (!old) return;
  old.live = false;
  planning.delete(old);
  old.sampler.release();
  for (const texture of old.textures) close(texture?.levels);
  chapters.delete(index);
}

function close(levels: readonly Image[] | undefined): void {
  for (const level of levels ?? []) if (level instanceof ImageBitmap) level.close();
}

/** Plans the textures of `chapter` again (after its load, or when the canvas grows). */
function replan(chapter: Loaded): void {
  if (chapter.info.pictures.length === 0 || !canvas) return;
  const scale = fitOf(chapter.info.width, chapter.info.height, canvas.width, canvas.height).scale;
  chapter.plans = chapter.sampler.plan(scale);
  planning.add(chapter);
}

/** The first picture of `chapter` whose planned size is larger than what its texture serves. */
function needed(chapter: Loaded): number | null {
  for (const [i, plan] of chapter.plans.entries()) {
    const serves = chapter.serves[i];
    if (plan === null || (serves !== undefined && serves.width >= plan.width && serves.height >= plan.height)) continue;
    return i;
  }
  return null;
}

/** Makes the next texture that a planned chapter needs, if there is one. */
async function makeTexture(): Promise<TextureMade | null> {
  for (const chapter of planning) {
    const i = needed(chapter);
    const plan = i === null ? null : chapter.plans[i];
    if (i === null || !plan) {
      planning.delete(chapter);
      continue;
    }
    let levels;
    try {
      levels = chapter.sampler.texture(i, plan.width, plan.height);
      // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- a picture that does not decode does not show; the export reports the bad file
    } catch {
      chapter.serves[i] = { width: Infinity, height: Infinity };
      return null;
    }
    const bitmaps = await Promise.all(levels.map((l) => createImageBitmap(new ImageData(l.pixels, l.width, l.height))));
    if (!chapter.live) {
      close(bitmaps);
      return null;
    }
    const width = levels[0]?.width ?? 0;
    const height = levels[0]?.height ?? 0;
    close(chapter.textures[i]?.levels);
    chapter.textures[i] = { levels: bitmaps, width, height };
    // A raster file gives at most its own pixels: a larger plan would make the same texture.
    const all = width < plan.width || height < plan.height;
    chapter.serves[i] = all ? { width: Infinity, height: Infinity } : { width, height };
    chapter.made += 1;
    painted = null;
    draw();
    return { index: chapter.index, id: chapter.id, made: chapter.made };
  }
  return null;
}

function apply(message: ToRender, module: SamplerModule): Promise<TextureMade | null> | null {
  tools ??= {
    newPath: () => new Path2D(),
    pick: (...args) => module.pick(...args),
    scratch: scratchOf,
  };
  switch (message.kind) {
    case "canvas":
      canvas = message.canvas;
      canvas.width = message.width;
      canvas.height = message.height;
      context = canvas.getContext("2d", { alpha: false });
      for (const chapter of chapters.values()) replan(chapter);
      break;
    case "size":
      if (canvas && (canvas.width !== message.width || canvas.height !== message.height)) {
        const grows = message.width > canvas.width || message.height > canvas.height;
        canvas.width = message.width;
        canvas.height = message.height;
        // A larger canvas can need larger textures; a smaller one takes smaller levels.
        if (grows) for (const chapter of chapters.values()) replan(chapter);
      }
      break;
    case "add": {
      drop(message.index);
      const info = sceneInfo(message.scene);
      const chapter: Loaded = {
        index: message.index,
        id: message.id,
        info,
        paths: new Map(),
        textures: [],
        plans: [],
        serves: [],
        made: 0,
        live: true,
        sampler: module.load(message.scene),
        last: Math.max(info.frames - 1, 0),
      };
      chapters.set(message.index, chapter);
      replan(chapter);
      break;
    }
    case "remove":
      drop(message.index);
      break;
    case "show":
      // The page asks for one frame at a time, the last that it wants (client.ts): when the worker
      // is late, the frames between are skipped, and the picture follows the audio clock.
      wanted = { index: message.index, frame: message.frame, camera: message.camera };
      draw();
      return null;
    case "texture":
      return makeTexture();
    case "clear":
      for (const index of chapters.keys()) drop(index);
      wanted = { index: null, frame: 0, camera: 0 };
      break;
  }
  // A change of the canvas or of the chapters: paint the wanted frame again.
  painted = null;
  draw();
  return null;
}

/** Takes one message of the page: the frame shows when the task ends. It says whether textures
 * wait to be made (the page then asks for "texture" tasks), and the texture that it made. */
export async function take(_worker: unknown, message: ToRender): Promise<Rendered> {
  sampler ??= loadSampler();
  const made = await apply(message, await sampler);
  return { made, more: planning.size > 0 };
}

/** The surface of the stills: canvases of the worker, and the bitmaps of the textures. */
const STILLS: StillSurface<Path2D, Image> = {
  makeCanvas: (width, height) => {
    const made = new OffscreenCanvas(width, height);
    const found = made.getContext("2d");
    if (found === null) throw new Error("the worker has no Canvas 2D");
    return { context: found, image: made, blob: () => made.convertToBlob({ type: "image/png" }) };
  },
  newPath: () => new Path2D(),
  bitmap: (level) => createImageBitmap(new ImageData(level.pixels, level.width, level.height)),
  close: (image) => {
    if (image instanceof ImageBitmap) image.close();
  },
};

/** Paints the still of each frame of `frames` of `scene` (#1265): a PNG blob each, in order. */
export async function stills(
  _worker: unknown,
  { scene, frames }: { scene: Uint8Array<ArrayBuffer>; frames: number[] },
): Promise<Blob[]> {
  sampler ??= loadSampler();
  return paintStills(await sampler, scene, frames, STILLS);
}
