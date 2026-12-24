// The messages between the page and the render task (render-task.ts). The page owns the
// player's clock and posts which frame of which chapter shows; the worker samples that frame
// (aula-engine) and paints it on the canvas of the stage, which it controls. Both
// sides are aula's code, in the same run: the messages are read as their types. Each task answers
// with the texture that it made, and whether textures wait to be made.

import type { CaptionColors, CaptionSize, SceneFile } from "aula-engine";

/** The captions of a chapter, shaped (docs/contracts/build-play.md, "The shaped captions"). */
export interface ShapedCaptions {
  /** The outlines of the glyphs of the captions of its video. */
  outlines: Int32Array;
  /** The shape of each caption block. */
  blocks: readonly Int32Array[];
}

/** The key in `runStorage` of the milliseconds of each paint of the render worker: its entry
 * (pool-worker-main.ts) gives them to a benchmark as `aulaPaintTimes`. */
export const PAINT_TIMES = "paint-times";

/** A message from the page to the render worker. */
export type ToRender =
  /** The canvas of the stage, one time, and its size in pixels. */
  | { kind: "canvas"; canvas: OffscreenCanvas; width: number; height: number }
  /** The stage has a new size in pixels. */
  | { kind: "size"; width: number; height: number }
  /** The scene `id` (its bytes come on the scene port: `RenderScene`) is chapter `index`, in place
   * of the one it had, with its captions. The worker plans the textures of its pictures. */
  | { kind: "add"; index: number; id: number; captions: ShapedCaptions }
  /** Chapter `index` is gone. */
  | { kind: "remove"; index: number }
  /** Shows chapter `index` at its second `seconds`, with the camera at its second `camera`
   * (#1247: `seconds / speed`), or no picture (null). The worker finds the frames. */
  | { kind: "show"; index: number | null | undefined; seconds: number; camera: number }
  /** The caption over the frame: block `block` of chapter `index` (null: no caption), in `size`
   * and `colors`, with the word of index `mark` as the spoken word (none: no mark). The worker
   * makes its picture (`caption` of the sampler) from the shape that came with the scene,
   * and paints it after each frame of that chapter, higher by `lift` (a share of the height of
   * the canvas) while the controls cover the bottom. `height` is the CSS height of the stage: the
   * caption has the same CSS size at each size of the player. */
  | {
      kind: "caption";
      index: number;
      block: number | null | undefined;
      size: CaptionSize;
      colors: CaptionColors;
      mark: number | null | undefined;
      lift: number;
      height: number;
    }
  /** Makes the next texture that a loaded chapter needs, if there is one. */
  | { kind: "texture" }
  /** Every chapter is gone. */
  | { kind: "clear" };

/** The player's scene `id` with its pictures (a copy, transferred), from the page to the render worker
 * over a `MessagePort` of their own (the scene port of render-task.ts), posted at once when the
 * page gets the scene: a task of the pool waits on the page while the render worker is busy, and
 * the bytes would wait there with it and cross the page's thread later (#1324). The `add` task
 * of the same `id` waits in the worker for them. */
export interface RenderScene {
  id: number;
  scene: SceneFile;
}

/** A message from the page to the slide task (render-task.ts, #1262): the same sampler and
 * painter as the player, on the slides page's own canvas, one slide at a time. `show` paints
 * frame `frame` of the picture scene `key`, with the chrome when `chrome` (a chapter slide),
 * and frame `textFrame` of the scene of the texts of the chapter over it (null: no text). The page sends no chapter bytes: the
 * scene and the scene of the texts arrive in the render worker from the build worker, under the same
 * keys (`SlideChapterBytes`, #1324), and a `show` for a chapter whose bytes have not arrived
 * yet waits for them in the worker. */
export type ToSlide =
  | { kind: "canvas"; canvas: OffscreenCanvas; width: number; height: number }
  | { kind: "size"; width: number; height: number }
  | {
      kind: "show";
      key: string;
      frame: number;
      camera: number;
      chrome: boolean;
      textFrame: number | null | undefined;
    };

/** A chapter's bytes from the build worker straight to the render worker (#1324), over the
 * `MessagePort` between the two (installed by the slide port task of render-task.ts): its
 * picture scene under `key`, and the scene of the texts of its slides (null for the title card), with their
 * `ArrayBuffer`s transferred. The page never holds them. */
export interface SlideChapterBytes {
  kind: "chapter";
  key: string;
  scene: SceneFile;
  texts: SceneFile | null | undefined;
}

/** A texture that the worker made for the scene `id` of chapter `index`: `made` textures of that
 * scene in all, the ones it made again too (the web tests read the number). */
export interface TextureMade {
  index: number;
  id: number;
  made: number;
}

/** The answer of a task: the texture that it made, and whether textures wait to be made. */
export interface Rendered {
  made: TextureMade | null | undefined;
  more: boolean;
}
