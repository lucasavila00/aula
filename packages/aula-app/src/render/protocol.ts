// The messages between the page and the render worker (render-worker.ts). The page owns the
// player's clock and posts which frame of which chapter shows; the worker samples that frame
// (@beff/aula-core/sampler) and paints it on the canvas of the stage, which it controls. Both
// sides are aula's code, in the same run: the messages are read as their types. The worker posts
// back only the textures that it made.

/** A message from the page to the render worker. */
export type ToRender =
  /** The canvas of the stage, one time, and its size in pixels. */
  | { kind: "canvas"; canvas: OffscreenCanvas; width: number; height: number }
  /** The stage has a new size in pixels. */
  | { kind: "size"; width: number; height: number }
  /** The scene of chapter `index` (a copy, transferred), in place of the one it had. `id` names
   * this scene. The worker makes the textures of its pictures. */
  | { kind: "add"; index: number; id: number; scene: Uint8Array<ArrayBuffer> }
  /** Chapter `index` is gone. */
  | { kind: "remove"; index: number }
  /** Shows frame `frame` of chapter `index`, or no picture (null). */
  | { kind: "show"; index: number | null; frame: number }
  /** Every chapter is gone. */
  | { kind: "clear" };

/** A message from the render worker to the page: it made a texture of the scene `id` of chapter
 * `index`, which now has `ready` textures, and `made` textures since the worker started (the web
 * tests read the numbers). */
export type FromRender = { kind: "textures"; index: number; id: number; ready: number; made: number };
