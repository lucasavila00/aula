// The music bed: one looped take of each instrument of aula's stem library, under the narration. The program and the player
// make the music in Rust: `crates/aula-stage/src/music.rs` says how, and `crates/aula-site/src/stems.rs` has the files.

import type { Track } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import { type BedMix, type BedPick, getEngine, type RunStorageCapability } from "aula-engine";

/** The name of an instrument of the library. */
export type InstrumentName = keyof BedMix["ducksDb"];

/** The mix of a bed. The mix of aula is `catalog.mix` of the engine. */
export type MusicMix = BedMix;

/** The bed of the track `track` for `seed`: its name (`major-125: pulse-2 piano-0 …`) and the
 * take of each instrument, in the order of the instruments of the track. The engine picks the
 * takes with its fixed hash. */
export function pickBed(capabilities: Capabilities<RunStorageCapability>, track: Track, seed: string): BedPick {
  return getEngine(capabilities).music.pickBed(track, seed);
}
