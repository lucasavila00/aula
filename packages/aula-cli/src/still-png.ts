// The PNG of the first frame of a scene, drawn by the renderer component: the thumbnail of a
// video for `aula preview <out> thumbnail`. No ffmpeg.

import type { Capabilities } from "@beff/diy";
import type { AssetsCapability, RunStorageCapability } from "aula-engine";

import { getRendererMemoized } from "./renderer.ts";

/** The PNG of the first frame of `scene`, at the size of a still of `aula preview`. */
export async function stillPng(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  scene: Uint8Array,
): Promise<Uint8Array> {
  const render = await getRendererMemoized(capabilities);
  using player = render.Player.load(scene);
  using picture = player.still(0, false);
  return picture.png();
}
