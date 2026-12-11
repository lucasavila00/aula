// One still of a chapter, painted in the browser with the player's engine (#1265): the sampler
// of `@beff/aula-core/sampler` reads a frame of a scene and `paint.ts` draws it on a canvas —
// the same engine and painter as the live video (render-task.ts), textures made first as there.
// `stillBlob` paints the frame on a 1280×720 canvas and gives its PNG Blob; the article script
// (article-stills.ts) puts each blob as an `img` in its placeholder when the article page loads.
//
// Everything is kept in RAM for the life of the page (one article page paints each still of one
// video one time): each blob by chapter and frame, so no still is ever painted twice, and each
// scene's sampler with its textures, so the next paragraph of a chapter needs no new load. The
// samplers are never released: the page that owns them goes away with the page load.

import {
  loadSampler,
  sceneInfo,
  type SamplerModule,
  type SceneSampler,
  type TextureLevel,
} from "@beff/aula-core/sampler";

import { type ContextLike, fitOf, paint, type PaintedScene, type PathLike, type Scratch, type Tools } from "./paint.ts";

/** The size of a still: 1280×720, the size of the exported video. */
const STILL_WIDTH = 1280;
const STILL_HEIGHT = 720;

/** A canvas to paint a still (or a texture blend) on, and its PNG blob. */
interface StillCanvas<P extends PathLike, I> {
  context: ContextLike<P, I>;
  /** The canvas as a drawable: the scratch of a blend. */
  image: I;
  blob(): Promise<Blob>;
}

/** What painting a still makes: canvases, paths, and the bitmaps of the textures. */
export interface StillSurface<P extends PathLike, I> {
  makeCanvas(width: number, height: number): StillCanvas<P, I>;
  newPath(): P;
  bitmap(level: TextureLevel): Promise<I>;
}

/** A chapter loaded for painting: its sampler, what the painter keeps, and its last frame. */
interface Loaded<P extends PathLike, I> extends PaintedScene<P, I> {
  sampler: SceneSampler;
  last: number;
}

/** The sampler module, loaded on the first still. */
let samplerModule: Promise<SamplerModule> | undefined;
const moduleOf = (): Promise<SamplerModule> => (samplerModule ??= loadSampler());

/** The stills of one set of scenes (one per chapter, in order): a painter per set, kept by
 * `stillBlob`. The unit tests make one with a fake surface. */
export class StillPainter<P extends PathLike, I> {
  readonly #scenes: readonly Uint8Array[];
  readonly #surface: StillSurface<P, I>;
  readonly #loaded = new Map<number, Promise<Loaded<P, I>>>();
  readonly #blobs = new Map<string, Promise<Blob>>();

  constructor(scenes: readonly Uint8Array[], surface: StillSurface<P, I>) {
    this.#scenes = scenes;
    this.#surface = surface;
  }

  /** Loads chapter `chapter`: its sampler, and the textures of its pictures made for a still. */
  #load(chapter: number): Promise<Loaded<P, I>> {
    let found = this.#loaded.get(chapter);
    if (found !== undefined) return found;
    found = (async (): Promise<Loaded<P, I>> => {
      const bytes = this.#scenes[chapter];
      if (bytes === undefined || bytes.length === 0) throw new Error(`no scene of chapter ${String(chapter)}`);
      const module = await moduleOf();
      const info = sceneInfo(bytes);
      const sampler = module.load(bytes);
      const scale = fitOf(info.width, info.height, STILL_WIDTH, STILL_HEIGHT).scale;
      const plans = sampler.plan(scale);
      const textures = await Promise.all(
        plans.map(async (plan, i) => {
          if (plan === null) return undefined;
          let levels: TextureLevel[];
          try {
            levels = sampler.texture(i, plan.width, plan.height);
            // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- a picture that does not decode does not show in the still, as in the live video (render-task.ts)
          } catch {
            return undefined;
          }
          const bitmaps = await Promise.all(levels.map((level) => this.#surface.bitmap(level)));
          return { levels: bitmaps, width: levels[0]?.width ?? 0, height: levels[0]?.height ?? 0 };
        }),
      );
      return { info, paths: new Map(), textures, sampler, last: Math.max(info.frames - 1, 0) };
    })();
    this.#loaded.set(chapter, found);
    return found;
  }

  /** The PNG blob of `frame` of chapter `chapter`, painted one time and then kept. */
  blob(chapter: number, frame: number): Promise<Blob> {
    const key = `${String(chapter)}:${String(frame)}`;
    let found = this.#blobs.get(key);
    if (found !== undefined) return found;
    found = (async (): Promise<Blob> => {
      const loaded = await this.#load(chapter);
      const at = Math.min(Math.max(Math.round(frame), 0), loaded.last);
      const module = await moduleOf();
      const canvas = this.#surface.makeCanvas(STILL_WIDTH, STILL_HEIGHT);
      const tools: Tools<P, I> = {
        newPath: () => this.#surface.newPath(),
        pick: (...args) => module.pick(...args),
        scratch: (width, height): Scratch<P, I> => {
          const made = this.#surface.makeCanvas(width, height);
          return { context: made.context, image: made.image };
        },
      };
      const fit = fitOf(loaded.info.width, loaded.info.height, STILL_WIDTH, STILL_HEIGHT);
      // At 1× the camera frame is the frame itself, as in the live video at speed 1.
      paint(canvas.context, loaded.sampler.frame(at, at), loaded, fit, tools);
      return canvas.blob();
    })();
    this.#blobs.set(key, found);
    return found;
  }
}

/** The surface of the page: real canvases, paths and bitmaps. */
const domSurface = (): StillSurface<Path2D, ImageBitmap | HTMLCanvasElement> => ({
  makeCanvas: (width, height) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("the page has no Canvas 2D");
    return {
      context,
      image: canvas,
      blob: () =>
        new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((blob) => {
            if (blob === null) reject(new Error("the still gave no blob"));
            else resolve(blob);
          });
        }),
    };
  },
  newPath: () => new Path2D(),
  bitmap: (level) => createImageBitmap(new ImageData(level.pixels, level.width, level.height)),
});

/** The painter of each set of scenes `stillBlob` was asked for (one article page: one video). */
const painters = new WeakMap<readonly Uint8Array[], StillPainter<Path2D, ImageBitmap | HTMLCanvasElement>>();

/** The still of `frame` of chapter `chapter` of `scenes` (one scene per chapter, in order), as a
 * PNG blob painted on a 1280×720 canvas with the player's engine. Each still is painted one
 * time: the blob is kept in RAM by chapter and frame. */
export function stillBlob(scenes: readonly Uint8Array[], chapter: number, frame: number): Promise<Blob> {
  let painter = painters.get(scenes);
  if (painter === undefined) {
    painter = new StillPainter(scenes, domSurface());
    painters.set(scenes, painter);
  }
  return painter.blob(chapter, frame);
}
