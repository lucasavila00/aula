// The messages between the page and the render task (render-task.ts). The page owns the
// player's clock and posts which second of which chapter shows; the worker samples that second
// (aula-engine) and paints it on the canvas of the stage, which it controls. Both
// sides are aula's code, in the same run: the messages are read as their types.

import type { Behind, SceneFile } from "aula-engine";
import type { CaptionColors, CaptionSize } from "aula-contract";

import type { Resolution } from "../settings.ts";

/** The captions of a chapter, shaped: the numbers that crates/aula-caption writes and reads. */
export interface ShapedCaptions {
  /** The outlines of the glyphs of the captions of its video. */
  outlines: Int32Array;
  /** The shape of each caption block. */
  blocks: readonly Int32Array[];
}

/** The key in `runStorage` of the milliseconds of each paint of the render worker: its entry
 * (paint-worker.ts) gives them to a benchmark as `aulaPaintTimes`. */
export const PAINT_TIMES = "paint-times";

/** The index of the thumbnail of the video: a scene of one frame, which the worker paints as a chapter. */
export const THUMBNAIL = -1;

/** Asks for the picture of a caption: block `block` of chapter `index`, in `size` and `colors`, with the word of index
 * `mark` as the spoken word (none: no mark). The worker makes it (`caption` of the sampler) from the shape that came with
 * the scene, for a stage of `width`×`height` pixels. `cssHeight` is the CSS height of the stage: the caption has the same
 * CSS size at each size of the player. */
export interface ToCaption {
  index: number;
  block: number;
  size: CaptionSize;
  colors: CaptionColors;
  mark: number | null | undefined;
  width: number;
  height: number;
  cssHeight: number;
}

/** The picture of a caption: as wide as the stage, with only the rows of the caption. `top` is its first row on the
 * stage, in pixels. */
export interface CaptionPicture {
  image: ImageBitmap;
  top: number;
}

/** A message from the page to the render worker. An `index` is the one of a chapter, or `THUMBNAIL`. */
export type ToRender =
  /** The canvas of the picture, one time, and the size of the stage in pixels. The canvas gets `share` of the width and of
   * the height: the browser makes it as large as the stage. The answer comes when the chapters have the bitmaps for the
   * whole stage. */
  | { kind: "canvas"; canvas: OffscreenCanvas; width: number; height: number; share: Resolution }
  /** The stage has a new size in pixels, or the picture has a new share of it. The answer is that of `canvas`. */
  | { kind: "size"; width: number; height: number; share: Resolution }
  /** The scene with the number `id` (`LoadedChapter.scene`) is chapter `index`, in place of the one it had, with its
   * captions. The worker gets the bitmaps of its pictures, and then answers with `Prepared`. The answer is nothing for a
   * chapter that is dropped before. It does nothing for a scene that the last state of the
   * video does not have: the page gets that state next. */
  | { kind: "add"; index: number; id: number; captions: ShapedCaptions }
  /** Chapter `index` is gone. */
  | { kind: "remove"; index: number }
  /** Shows chapter `index` at its second `seconds`, with the ambient motion at its second `ambientSeconds`
   * (#1247: `seconds / speed`), or no picture (null). The worker paints that exact time. With `behind` "clip" the page
   * shows a clip below the canvas. */
  | { kind: "show"; index: number | null | undefined; seconds: number; ambientSeconds: number; behind: Behind }
  /** Every chapter is gone. */
  | { kind: "clear" };

/** A message from the page to the slide task (render-task.ts, #1262): the same sampler and
 * painter as the player, on the slides page's own canvas, one slide at a time. `show` paints
 * second `seconds` of the picture scene `key`,
 * and second `textSeconds` of the scene of the texts of the chapter over it (null: no text). The page sends no chapter bytes: the
 * videos (src/saved/host.ts) give the scene and the scene of the texts under the same
 * keys (`SlideChapterBytes`, #1324). */
export type ToSlide =
  | { kind: "canvas"; canvas: OffscreenCanvas; width: number; height: number }
  | { kind: "size"; width: number; height: number }
  | {
      kind: "show";
      key: string;
      seconds: number;
      ambientSeconds: number;
      textSeconds: number | null | undefined;
    };

/** The bytes of a chapter for its slides, in the paint worker: its picture scene under `key`, and the scene of the
 * texts of its slides (null when it has no paragraph). The page never holds them. */
export interface SlideChapterBytes {
  key: string;
  scene: SceneFile;
  texts: SceneFile | null | undefined;
}

/** The scene `id` of chapter `index` is prepared: the paint worker has each bitmap that it needs. */
export interface Prepared {
  index: number;
  id: number;
}
