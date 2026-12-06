import { Capabilities, type Capability } from "@beff/diy";

/** The G2P result of one cue, kept as a value and passed to the notes of `aula check`. */
export interface CuePhonemes {
  /** The cue words joined with one space. */
  spoken: string;
  /** The phonemes of the whole cue. */
  phonemes: string;
  /** The texts that went to eSpeak NG, in the order of the cue. */
  unknowns: string[];
  /** The phonemes of each word alone, same order as the cue words. */
  alonePhonemes: string[];
}

/** Vocab-filtered cue and alone phonemes from one `CuePhonemes` value. */
export interface FilteredCuePhonemes {
  cue: string;
  alone: readonly string[];
}

/** Per-run store for `aula check`: typed maps of the values this package reuses inside one run.
 * Clear at the end of the run. Do not keep across runs. */
export interface RunStorage {
  readonly cuePhonemes: Map<string, CuePhonemes>;
  readonly filteredCue: Map<string, FilteredCuePhonemes>;
  clear(): void;
}

export type RunStorageCapability = Capability<"runStorage", RunStorage>;

/** In-memory `RunStorage` for one process run. */
export class InMemoryRunStorage implements RunStorage {
  readonly cuePhonemes = new Map<string, CuePhonemes>();
  readonly filteredCue = new Map<string, FilteredCuePhonemes>();

  clear(): void {
    this.cuePhonemes.clear();
    this.filteredCue.clear();
  }
}

/** Returns the value for `id` in `map`, or computes, stores, and returns it. */
export function getOrCompute<T>(map: Map<string, T>, id: string, compute: () => T): T {
  const hit = map.get(id);
  if (hit !== undefined) return hit;
  const value = compute();
  map.set(id, value);
  return value;
}

/** Diy bag that holds only the per-run store. */
export function runStorageCapabilities(runStorage: RunStorage) {
  return Capabilities.create<RunStorageCapability>({ runStorage });
}
