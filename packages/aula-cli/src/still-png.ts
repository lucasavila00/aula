// The PNG of the first frame of a scene, drawn by the renderer component: the thumbnail of a
// video for `aula preview <out> thumbnail` (#1642). No ffmpeg.

import { render } from "./generated/aula-render.js";

/** The PNG of the first frame of `scene`, at the size of a still of `aula preview`. */
export function stillPng(scene: Uint8Array): Uint8Array {
  using player = render.Player.load(scene);
  using picture = player.still(0, false, 0);
  return picture.png();
}
