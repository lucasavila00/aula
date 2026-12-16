// The PNG of one frame of a scene, drawn by the renderer component. No ffmpeg.

import { render } from "./generated/aula-render.js";

/** The PNG of the first frame of `scene` at the size of a still of `aula preview` (#1642): the
 * thumbnail of a video. */
export function stillPng(scene: Uint8Array): Uint8Array {
  using player = render.Player.load(scene);
  using picture = player.still(0, false, 0);
  return picture.png();
}

/** The PNG of frame `frame` of the scene `scene` (854×480). */
export function framePng(scene: Uint8Array, frame: number): Uint8Array {
  return render.Player.load(scene).png(frame);
}
