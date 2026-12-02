// The speech of the cues of a chapter of the engine's narration script, one cue at a time, for a
// build that narrates while it plays (the web app's).
// The speech of each cue is kept, keyed by its text, its speed and the narrator's id (the model,
// its revision, the voice and the backend), so a cue whose words did not change is not narrated
// again. The lead-in and the
// pause of a cue are not in the key: the engine places them.

import type { Capability } from "@beff/diy";
import type { Narrator } from "./narrator.ts";
import type { ScriptCue } from "@beff/aula/text";
import type { Speech } from "./kokoro.ts";

/** The speech of each narrated cue, by key. */
export interface SpeechStore {
  get(key: string): Promise<Speech | null>;
  put(key: string, speech: Speech): Promise<void>;
}
export type SpeechStoreCapability = Capability<"store", SpeechStore>;

/** The store key of a cue spoken by narrator `id`: everything that changes its speech. */
export function cueKey(cue: ScriptCue, id: string): string {
  return JSON.stringify({ text: cue.text, speed: cue.speed, narrator: id });
}
/** The speech of the leading cues of `cues` that `store` has from narrator `id`, up to the
 * first one it has not. */
export async function storedSpeeches(store: SpeechStore, id: string, cues: readonly ScriptCue[]): Promise<Speech[]> {
  const out: Speech[] = [];
  for (const cue of cues) {
    const speech = await store.get(cueKey(cue, id));
    if (!speech) break;
    out.push(speech);
  }
  return out;
}

/** The speech of `cue`: from `store`, or narrated with `narrator` and kept in `store`. */
export async function narrateCue(
  narrator: Pick<Narrator, "id" | "speak">,
  store: SpeechStore,
  cue: ScriptCue,
): Promise<Speech> {
  const key = cueKey(cue, narrator.id);
  const kept = await store.get(key);
  if (kept) return kept;
  const speech = await narrator.speak(cue.text, cue.speed);
  await store.put(key, speech);
  return speech;
}
