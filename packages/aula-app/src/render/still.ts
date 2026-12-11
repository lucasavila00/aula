// The stills of a chapter for its article (#1265), painted with the player's painter: the sampler
// of `@beff/aula-core/sampler` reads a frame of the scene and `paint.ts` draws it on a canvas of
// 1280×720, the size of the exported video, with the textures of its pictures made first as the
// render task makes them. A still is the picture of its paragraph alone (#1284): the sampler
// gives it without the chrome, so no docked heading (the title and its chapter number) is in it.
// The render task (render-task.ts) runs it on its worker with OffscreenCanvas, so the page has
// one sampler; the unit tests give a fake surface.

import { sceneInfo, type SamplerModule, type TextureLevel } from "@beff/aula-core/sampler";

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
  /** Frees a bitmap of `bitmap`, once the stills are painted. */
  close(image: I): void;
}

/** The PNG blob of each frame of `frames` of `scene`, in order: a frame past the end is the last
 * frame, and a frame that is in `frames` two times is painted one time. The sampler and the
 * textures are freed after the last still. */
export async function paintStills<P extends PathLike, I>(
  module: SamplerModule,
  scene: Uint8Array,
  frames: readonly number[],
  surface: StillSurface<P, I>,
): Promise<Blob[]> {
  const info = sceneInfo(scene);
  const sampler = module.load(scene);
  const bitmaps: I[] = [];
  try {
    const fit = fitOf(info.width, info.height, STILL_WIDTH, STILL_HEIGHT);
    const textures = await Promise.all(
      sampler.plan(fit.scale).map(async (plan, i) => {
        if (plan === null) return undefined;
        let levels: TextureLevel[];
        try {
          levels = sampler.texture(i, plan.width, plan.height);
          // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- a picture that does not decode does not show, as in the live video (render-task.ts)
        } catch {
          return undefined;
        }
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
    const blobs = new Map<number, Promise<Blob>>();
    return await Promise.all(
      frames.map((frame) => {
        const at = Math.min(Math.max(Math.round(frame), 0), last);
        let found = blobs.get(at);
        if (found === undefined) {
          const canvas = surface.makeCanvas(STILL_WIDTH, STILL_HEIGHT);
          // At 1× the camera frame is the frame itself, as in the live video at speed 1. Without
          // the chrome (#1284): no docked heading in a still.
          paint(canvas.context, sampler.frameWithoutChrome(at, at), painted, fit, tools);
          found = canvas.blob();
          blobs.set(at, found);
        }
        return found;
      }),
    );
  } finally {
    sampler.release();
    for (const bitmap of bitmaps) surface.close(bitmap);
  }
}
