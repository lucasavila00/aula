// The render worker, an entry file: it holds the sampler of each loaded chapter (the core wasm
// module of crates/aula-sampler, @beff/aula-core/sampler) and paints the frame that the page asks
// for on the canvas of the stage, with Canvas 2D (paint.ts). The page's thread only posts the
// frame to show, so a long frame does not stop the controls or the sound.
//
// The worker also makes the textures of the pictures (#896), with the Rust code of the export,
// outside the frames: when a chapter loads, it plans each texture from the scene for the backing
// size of the canvas (its CSS size times the device pixel ratio), and makes it with its mip chain.
// When the backing size grows, it makes again only the textures whose planned size is now larger
// than their level 0; until a new texture is ready, frames use the old one. When the backing size
// gets smaller, it makes nothing: a frame takes a smaller level, and never upscales.

import { loadSampler, sceneInfo, type SamplerModule, type SceneSampler } from "@beff/aula-core/sampler";

import { fitOf, type Fit, paint, type PaintedScene, type Scratch, type Tools } from "./paint.ts";
import type { FromRender, ToRender } from "./protocol.ts";

type Image = ImageBitmap | OffscreenCanvas;

/** A loaded chapter: its sampler and what the painter keeps. */
interface Loaded extends PaintedScene<Path2D, Image> {
  index: number;
  id: number;
  sampler: SceneSampler;
  /** The last frame of the scene. */
  last: number;
  /** False once the chapter is dropped: its textures that are being made are closed. */
  live: boolean;
  /** The largest planned size that the texture of each picture serves: its level 0, or no limit
   * for a raster file that gave all its pixels. */
  serves: ({ width: number; height: number } | undefined)[];
}

const chapters = new Map<number, Loaded>();
let canvas: OffscreenCanvas | null = null;
let context: OffscreenCanvasRenderingContext2D | null = null;
/** What shows now, and what was painted last (so a frame is not painted two times). */
let wanted: { index: number | null; frame: number } = { index: null, frame: 0 };
/** True while a paint of the wanted frame waits in the worker's task queue. */
let queued = false;
let painted: { index: number | null; frame: number; chapter: Loaded | null } | null = null;
/** The milliseconds of each paint (the last 100 000). A benchmark reads them in the worker
 * (`pnpm bench:fps`, as `aulaPaintTimes`). */
const times: number[] = [];
Reflect.set(self, "aulaPaintTimes", times);
let sampler: SamplerModule | null = null;
/** The messages that came while the sampler loads. */
const waiting: ToRender[] = [];
/** The textures made since the worker started. The page shows the number (`data-pictures`). */
let made = 0;
/** The chapters whose textures are planned again, in order, and whether a pass runs. */
const planning = new Set<Loaded>();
let planner = false;
/** The scratch canvas of the blend of two levels: it only grows. */
let scratch: Scratch<Path2D, Image> | null = null;

function scratchOf(width: number, height: number): Scratch<Path2D, Image> {
  if (scratch === null || !(scratch.image instanceof OffscreenCanvas)) {
    const image = new OffscreenCanvas(width, height);
    const found = image.getContext("2d");
    if (found === null) throw new Error("the worker has no Canvas 2D");
    scratch = { context: found, image };
  } else if (scratch.image.width < width || scratch.image.height < height) {
    scratch.image.width = Math.max(width, scratch.image.width);
    scratch.image.height = Math.max(height, scratch.image.height);
  }
  return scratch;
}

/** What the painter makes and computes, once the sampler is loaded. */
let tools: Tools<Path2D, Image> | null = null;

/** Posts a message to the page. */
function tell(message: FromRender): void {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
  self.postMessage(message);
}

/** Paints the wanted frame, when it is not the one on the canvas. */
function draw(): void {
  if (!context || !canvas || !tools) return;
  const chapter = wanted.index === null ? null : (chapters.get(wanted.index) ?? null);
  const frame = chapter ? Math.min(Math.max(Math.round(wanted.frame), 0), chapter.last) : 0;
  if (painted && painted.chapter === chapter && painted.frame === frame) return;
  painted = { index: wanted.index, frame, chapter };
  if (!chapter) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const start = performance.now();
  const fit: Fit = fitOf(chapter.info.width, chapter.info.height, canvas.width, canvas.height);
  paint(context, chapter.sampler.frame(frame), chapter, fit, tools);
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
  if (chapter.info.pictures.length === 0) return;
  planning.add(chapter);
  if (!planner) {
    planner = true;
    void makeTextures().finally(() => {
      planner = false;
    });
  }
}

/** Makes the textures that the planned chapters need: one picture at a time, each after a task
 * of the worker, so the frames that the page asks for are painted between them. */
async function makeTextures(): Promise<void> {
  for (const chapter of planning) {
    planning.delete(chapter);
    if (!chapter.live || !canvas) continue;
    const scale = fitOf(chapter.info.width, chapter.info.height, canvas.width, canvas.height).scale;
    const plans = chapter.sampler.plan(scale);
    for (const [i, plan] of plans.entries()) {
      const old = chapter.textures[i];
      const serves = chapter.serves[i];
      if (plan === null || (serves !== undefined && serves.width >= plan.width && serves.height >= plan.height))
        continue;
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (!chapter.live) break;
      let levels;
      try {
        levels = chapter.sampler.texture(i, plan.width, plan.height);
        // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- a picture that does not decode does not show; the export reports the bad file
      } catch {
        continue;
      }
      const bitmaps = await Promise.all(
        levels.map((l) => createImageBitmap(new ImageData(l.pixels, l.width, l.height))),
      );
      if (!chapter.live) {
        close(bitmaps);
        break;
      }
      const width = levels[0]?.width ?? 0;
      const height = levels[0]?.height ?? 0;
      close(old?.levels);
      chapter.textures[i] = { levels: bitmaps, width, height };
      // A raster file gives at most its own pixels: a larger plan would make the same texture.
      const all = width < plan.width || height < plan.height;
      chapter.serves[i] = all ? { width: Infinity, height: Infinity } : { width, height };
      made += 1;
      const ready = chapter.textures.filter((t) => t !== undefined).length;
      tell({ kind: "textures", index: chapter.index, id: chapter.id, ready, made });
      painted = null;
      draw();
    }
  }
}

function take(message: ToRender, module: SamplerModule): void {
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
        serves: [],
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
      // Only the last frame that the page asked for is painted: when the worker is late, the
      // frames between are skipped, and the picture follows the audio clock.
      wanted = { index: message.index, frame: message.frame };
      if (!queued) {
        queued = true;
        setTimeout(() => {
          queued = false;
          draw();
        }, 0);
      }
      return;
    case "clear":
      for (const index of chapters.keys()) drop(index);
      wanted = { index: null, frame: 0 };
      break;
  }
  // A change of the canvas or of the chapters: paint the wanted frame again.
  painted = null;
  draw();
}

self.addEventListener("message", (event: MessageEvent<ToRender>) => {
  if (sampler) take(event.data, sampler);
  else waiting.push(event.data);
});

void loadSampler().then((module) => {
  sampler = module;
  for (const message of waiting.splice(0)) take(message, module);
});
