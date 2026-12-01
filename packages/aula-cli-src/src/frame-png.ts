// The PNG of one Lottie frame, drawn by the renderer component. No ffmpeg.

import { render } from "./generated/aula-render.js";

/** The PNG of frame `frame` of a Lottie document (854×480 for a scene). */
export function framePng(lottie: string, frame: number): Uint8Array {
  return render.Player.parse(new TextEncoder().encode(lottie)).png(frame);
}
