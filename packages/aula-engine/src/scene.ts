// The parts of a scene file (crates/aula-scene) that the checks and the tests read: its layers,
// with their segments and keys, its words and its outlines. The engine reads them
// (`read-scene`); this file only names the numbers of the format. It allocates: not for play.

import type { SceneParts } from "./generated/interfaces/aula-engine-engine.js";
import type { EngineClient } from "./load.ts";

/** The tracks of a `RAW` segment, by their place in its data. */
export const SLOT = {
  OUTLINE: 0,
  POSITION: 1,
  SCALE: 2,
  FILL_COLOR: 3,
  ROTATION: 3,
  FILL_OPACITY: 4,
  OPACITY: 4,
  STROKE_COLOR: 5,
  STROKE_OPACITY: 6,
  STROKE_WIDTH: 7,
  MORPH: 8,
} as const;

/** The flags of a layer (`CHROME`, `PICTURE`, `NOTICE`) and of a `RAW` segment (`FILL`, `STROKE`). */
export const LAYER = { CHROME: 1, PICTURE: 2, FILL: 4, STROKE: 8, NOTICE: 16 } as const;

/** The kinds of the segments of a layer. */
export const KIND = { HOLD: 0, TRANSFORM: 1, MORPH: 2, RAW: 3, PARTIAL: 4, BORDER_FILL: 5, ALONG: 6 } as const;

/** The parts of a scene that the engine reads (its layers from the bottom, its words and the
 * word where each outline starts), with `floats`: the same words as numbers. */
export type SceneData = SceneParts & { floats: Float32Array };

/** The parts of the scene `bytes`, read by the engine. */
export function readScene({ engine }: EngineClient, bytes: Uint8Array): SceneData {
  const { layers, words, outlines } = engine.readScene(bytes);
  return { layers, words, floats: new Float32Array(words.buffer, words.byteOffset, words.length), outlines };
}
