// The PNG of one frame of a scene, drawn by the renderer component. No ffmpeg.

import { render } from "./generated/aula-render.js";
import { encodePng } from "./png.ts";

/** The PNG of frame `frame` of the scene `scene` (854×480). */
export function framePng(scene: Uint8Array, frame: number): Uint8Array {
  return render.Player.load(scene).png(frame);
}

/** The PNG of frame `frame` of the scene `scene` at `width`×`height`: the poster of a video
 * (#1642). */
export function posterPng(scene: Uint8Array, frame: number, width: number, height: number): Uint8Array {
  const rgba = render.Player.load(scene).rgba(frame, width, height, undefined);
  return encodePng({ width, height, rgba });
}
