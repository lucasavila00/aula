// The stills of a chapter for its article (#1265), painted with the player's painter: the sampler
// of `aula-engine` reads a frame of the scene and `paint.ts` draws it on a canvas of
// 1280×720, the size of the exported video, with the textures of its pictures made first as the
// render task makes them. A still is the picture of its paragraph alone (#1284): the sampler
// gives it without the chrome, so no docked heading (the title and its chapter number) is in it.
// The render task (render-task.ts) runs it on its worker with OffscreenCanvas, so the page has
// one sampler; the unit tests give a fake surface.

import { fault, sceneInfo, type SamplerModule, type TextureLevel } from "aula-engine";

import { type ContextLike, fitOf, paint, type PaintedScene, type PathLike, type Scratch, type Tools } from "./paint.ts";

/** The size of a picture, in pixels. */
export interface StillSize {
  width: number;
  height: number;
}

/** The size of a still of an article: 1280×720, the size of the exported video. */
export const STILL_SIZE: StillSize = { width: 1280, height: 720 };
/** The size of a thumbnail: twice the widest box of the lists (288 CSS pixels), for a screen with
 * 2 pixels to the CSS pixel. A quarter of the pixels of a still, so a quarter of the time to
 * paint. */
export const THUMBNAIL_SIZE: StillSize = { width: 640, height: 360 };

/** A canvas to paint a still (or a texture blend) on, and its picture: the PNG blob of a still
 * of an article, the bitmap of a thumbnail. */
interface StillCanvas<P extends PathLike, I, O> {
  context: ContextLike<P, I>;
  /** The canvas as a drawable: the scratch of a blend. */
  image: I;
  picture(): Promise<O>;
}

/** What painting a still makes: canvases, paths, the bitmaps of the textures, and pictures `O`. */
export interface StillSurface<P extends PathLike, I, O> {
  makeCanvas(width: number, height: number): StillCanvas<P, I, O>;
  newPath(): P;
  bitmap(level: TextureLevel): Promise<I>;
  /** Frees a bitmap of `bitmap`, once the stills are painted. */
  close(image: I): void;
}

/** The picture of each frame of `frames` of `scene` at `size`, in order: a frame past the end is the last
 * frame, and a frame that is in `frames` two times is painted one time. The sampler and the
 * textures are freed after the last still. */
export async function paintStills<P extends PathLike, I, O>(
  module: SamplerModule,
  scene: Uint8Array,
  frames: readonly number[],
  size: StillSize,
  surface: StillSurface<P, I, O>,
): Promise<O[]> {
  const info = sceneInfo(scene);
  const sampler = module.load(scene);
  const bitmaps: I[] = [];
  try {
    const fit = fitOf(info.width, info.height, size.width, size.height);
    const textures = await Promise.all(
      sampler.plan(fit.scale).map(async (plan, i) => {
        if (plan == null) return undefined;
        // A picture that does not decode faults here: the stills task fails with the decode
        // message (#1326), instead of a PNG with the picture missing.
        const levels = sampler.texture(i, plan.width, plan.height);
        const made = await Promise.all(levels.map((level) => surface.bitmap(level)));
        bitmaps.push(...made);
        return { levels: made, width: levels[0]?.width ?? 0, height: levels[0]?.height ?? 0 };
      }),
    );
    const painted: PaintedScene<P, I> = { info, paths: new Map(), textures };
    const last = Math.max(info.frames - 1, 0);
    const tools: Tools<P, I> = {
      newPath: () => surface.newPath(),
      pick: (...args) => module.pick(...args),
      scratch: (width, height): Scratch<P, I> => {
        const made = surface.makeCanvas(width, height);
        return { context: made.context, image: made.image };
      },
    };
    const ats = frames.map((frame) => Math.min(Math.max(Math.round(frame), 0), last));
    // One picture for each frame, also when two asks round to the same frame.
    const pictures = new Map(
      [...new Set(ats)].map((at) => {
        const canvas = surface.makeCanvas(size.width, size.height);
        // At 1× the camera frame is the frame itself, as in the live video at speed 1. Without
        // the chrome (#1284): no docked heading in a still.
        paint(canvas.context, sampler.frameWithoutChrome(at, at), painted, fit, tools);
        return [at, canvas.picture()] as const;
      }),
    );
    return await Promise.all(
      ats.map((at) => pictures.get(at) ?? fault("a still of a frame that was not painted", "report it")),
    );
  } finally {
    sampler.release();
    for (const bitmap of bitmaps) surface.close(bitmap);
  }
}
