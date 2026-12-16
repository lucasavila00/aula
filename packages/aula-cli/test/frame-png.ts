// The PNG of one frame of a scene, drawn by the renderer component. No ffmpeg.

import { render } from "../src/generated/aula-render.js";

/** The PNG of frame `frame` of the scene `scene` (854×480). */
export function framePng(scene: Uint8Array, frame: number): Uint8Array {
  return render.Player.load(scene).png(frame);
}
