// The messages between the page and the render task (render-task.ts). The page owns the
// player's clock and posts which frame of which chapter shows; the worker samples that frame
// (@beff/aula-core/sampler) and paints it on the canvas of the stage, which it controls. Both
// sides are aula's code, in the same run: the messages are read as their types. Each task answers
// with the texture that it made, and whether textures wait to be made.

/** A message from the page to the render worker. */
export type ToRender =
  /** The canvas of the stage, one time, and its size in pixels. */
  | { kind: "canvas"; canvas: OffscreenCanvas; width: number; height: number }
  /** The stage has a new size in pixels. */
  | { kind: "size"; width: number; height: number }
  /** The scene of chapter `index` (a copy, transferred), in place of the one it had. `id` names
   * this scene. The worker plans the textures of its pictures. */
  | { kind: "add"; index: number; id: number; scene: Uint8Array<ArrayBuffer> }
  /** Chapter `index` is gone. */
  | { kind: "remove"; index: number }
  /** Shows frame `frame` of chapter `index` with the camera at frame `camera` (#1247: `frame /
   * speed`), or no picture (null). */
  | { kind: "show"; index: number | null; frame: number; camera: number }
  /** Makes the next texture that a loaded chapter needs, if there is one. */
  | { kind: "texture" }
  /** Every chapter is gone. */
  | { kind: "clear" };

/** A texture that the worker made for the scene `id` of chapter `index`: `made` textures of that
 * scene in all, the ones it made again too (the web tests read the number). */
export interface TextureMade {
  index: number;
  id: number;
  made: number;
}

/** The answer of a task: the texture that it made, and whether textures wait to be made. */
export interface Rendered {
  made: TextureMade | null;
  more: boolean;
}
