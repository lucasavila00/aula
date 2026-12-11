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

/** A message from the page to the slide task (render-task.ts, #1262): the same sampler and
 * painter as the player, on the slides page's own canvas, one slide at a time. `show` paints
 * frame `frame` of the picture scene `key` (its bytes ride along when the chapter changes,
 * null when it is the one loaded), with the chrome when `chrome` (a chapter slide), and the
 * text scene `textKey` over it when it has one (its bytes ride along when it changes). */
export type ToSlide =
  | { kind: "canvas"; canvas: OffscreenCanvas; width: number; height: number }
  | { kind: "size"; width: number; height: number }
  | {
      kind: "show";
      key: string;
      scene: Uint8Array<ArrayBuffer> | null;
      frame: number;
      camera: number;
      chrome: boolean;
      textKey: string | null;
      text: Uint8Array<ArrayBuffer> | null;
    };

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
