// A chapter's Lottie animation on its way from the build worker to the page, in parts. A chapter
// can have megabytes of Lottie JSON (each frame of each moving shape is a keyframe). The page
// must make the objects of the animation for lottie-web on its own thread. One message with the
// whole object, or one JSON.parse of the whole text, would hold that thread for tens of
// milliseconds: playback would stop for a moment. So the build worker posts the JSON in parts,
// and the page parses one part in each task, with a pause between two parts.

import type { LottieAnimation } from "@beff/aula-project";

/** The length of the JSON of one part, in characters. The page parses one in each task: a few
 * milliseconds. */
const PART = 200_000;

/** The JSON of `animation` in parts: the animation with no layers, then arrays of its layers. */
export function lottieParts(animation: LottieAnimation): string[] {
  const { layers, ...head } = animation;
  const parts = [JSON.stringify({ ...head, layers: [] })];
  let part: string[] = [];
  let length = 0;
  for (const layer of layers) {
    const text = JSON.stringify(layer);
    if (length > 0 && length + text.length > PART) {
      parts.push(`[${part.join(",")}]`);
      part = [];
      length = 0;
    }
    part.push(text);
    length += text.length + 1;
  }
  if (part.length > 0) parts.push(`[${part.join(",")}]`);
  return parts;
}

/** The animation of `parts` (`lottieParts`). It parses one part, then waits for `pause`, then
 * the next. */
export async function lottieOf(parts: readonly string[], pause: () => Promise<void>): Promise<LottieAnimation> {
  const [first, ...rest] = parts;
  if (first === undefined) throw new Error("a Lottie animation with no parts");
  const animation: LottieAnimation = JSON.parse(first);
  for (const part of rest) {
    await pause();
    const layers: unknown[] = JSON.parse(part);
    animation.layers.push(...layers);
  }
  return animation;
}
