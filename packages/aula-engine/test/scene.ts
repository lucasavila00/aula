// The layers of a scene file (crates/aula-scene) that the tests read, with their segments and keys. It allocates: not for
// play.

import type { Capabilities } from "@beff/diy";

import type { SceneLayer } from "../src/generated/component-types.ts";
import { getEngine, type RunStorageCapability, type SceneFile } from "../src/index.ts";

/** The layers of `scene` from the bottom, read by the engine. */
export const readScene = (capabilities: Capabilities<RunStorageCapability>, scene: SceneFile): SceneLayer[] =>
  getEngine(capabilities).engine.readScene(scene.bytes);
