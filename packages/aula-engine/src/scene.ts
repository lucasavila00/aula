// The parts of a scene file (crates/aula-scene) that the checks and the tests read: its layers,
// with their segments and keys, its words and its outlines. The engine reads them
// (`read-scene`); this file only names the numbers of the format. It allocates: not for play.

import type { Capabilities } from "@beff/diy";

import type { SceneFile, SceneParts } from "./generated/interfaces/aula-engine-engine.js";
import { getEngine } from "./load.ts";
import type { RunStorageCapability } from "./run-storage.ts";

/** The parts of a scene that the engine reads (its layers from the bottom, its words and the
 * word where each outline starts), with `floats`: the same words as numbers. */
export type SceneData = SceneParts & { floats: Float32Array };

/** A copy of `scene` with buffers of its own: `postMessage` can move them. */
export function copyScene({ bytes, pictures }: SceneFile): SceneFile {
  return {
    bytes: new Uint8Array(bytes),
    pictures: pictures.map((picture) => ({ name: picture.name, bytes: new Uint8Array(picture.bytes) })),
  };
}

/** The parts of `scene`, read by the engine. */
export function readScene(capabilities: Capabilities<RunStorageCapability>, scene: SceneFile): SceneData {
  const { layers, words, outlines } = getEngine(capabilities).engine.readScene(scene.bytes);
  return { layers, words, floats: new Float32Array(words.buffer, words.byteOffset, words.length), outlines };
}
