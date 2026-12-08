// The render task of the player's pool (src/pool/): the page runs each message of render/protocol.ts
// as a `take` task with the affinity "render", so one worker holds the canvas of the stage. That
// worker holds the sampler of each loaded chapter (the core wasm module of crates/aula-sampler,
// @beff/aula-core/sampler) and paints the frame that the page asks for on the canvas, with Canvas
// 2D (paint.ts). The page's thread only asks for the frame to show, so a long frame does not stop
// the controls or the sound.

import { loadSampler, sceneInfo, type SamplerModule, type SceneSampler } from "@beff/aula-core/sampler";

import { fitOf, type Fit, paint, type PaintedScene } from "./paint.ts";
import type { ToRender } from "./protocol.ts";

/** A loaded chapter: its sampler and what the painter keeps. */
interface Loaded extends PaintedScene<Path2D, ImageBitmap> {
  id: number;
  sampler: SceneSampler;
  /** The last frame of the scene. */
  last: number;
}

const chapters = new Map<number, Loaded>();
let canvas: OffscreenCanvas | null = null;
let context: OffscreenCanvasRenderingContext2D | null = null;
/** What shows now, and what was painted last (so a frame is not painted two times). */
let wanted: { index: number | null; frame: number } = { index: null, frame: 0 };
let painted: { index: number | null; frame: number; chapter: Loaded | null } | null = null;
/** The milliseconds of each paint (the last 100 000). A benchmark reads them in the worker
 * (`pnpm bench:fps`, as `aulaPaintTimes`). */
const times: number[] = [];
Reflect.set(self, "aulaPaintTimes", times);
/** The sampler, loaded on the first task. */
let sampler: Promise<SamplerModule> | null = null;
const newPath = (): Path2D => new Path2D();

/** Paints the wanted frame, when it is not the one on the canvas. */
function draw(): void {
  if (!context || !canvas) return;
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
  paint(context, chapter.sampler.frame(frame), chapter, fit, newPath);
  if (times.length >= 100_000) times.splice(0, 50_000);
  times.push(performance.now() - start);
}

/** Frees chapter `index`. */
function drop(index: number): void {
  const old = chapters.get(index);
  if (!old) return;
  old.sampler.release();
  for (const picture of old.pictures) picture?.close();
  chapters.delete(index);
}

function apply(message: ToRender, module: SamplerModule): void {
  switch (message.kind) {
    case "canvas":
      canvas = message.canvas;
      canvas.width = message.width;
      canvas.height = message.height;
      context = canvas.getContext("2d", { alpha: false });
      break;
    case "size":
      if (canvas && (canvas.width !== message.width || canvas.height !== message.height)) {
        canvas.width = message.width;
        canvas.height = message.height;
      }
      break;
    case "add": {
      drop(message.index);
      const info = sceneInfo(message.scene);
      chapters.set(message.index, {
        id: message.id,
        info,
        paths: new Map(),
        pictures: [],
        sampler: module.load(message.scene),
        last: Math.max(info.frames - 1, 0),
      });
      break;
    }
    case "pictures": {
      const chapter = chapters.get(message.index);
      if (chapter?.id !== message.id) {
        for (const picture of message.pictures) picture?.close();
        return;
      }
      chapter.pictures = message.pictures.map((p) => p ?? undefined);
      break;
    }
    case "remove":
      drop(message.index);
      break;
    case "show":
      // The page asks for one frame at a time, the last that it wants (client.ts): when the worker
      // is late, the frames between are skipped, and the picture follows the audio clock.
      wanted = { index: message.index, frame: message.frame };
      draw();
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

/** Takes one message of the page: the frame shows when the task ends. */
export async function take(_worker: unknown, message: ToRender): Promise<void> {
  sampler ??= loadSampler();
  apply(message, await sampler);
}
