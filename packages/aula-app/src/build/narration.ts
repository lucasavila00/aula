// The narration in the app's build, one cue at a time, with the pipeline of the CLI
// (@beff/aula-narration's `joinChapter`): the cues of a chapter of the engine's narration script.
// The speech of each cue is kept, keyed by its text, its speed, the voice and the model
// revision, so a cue whose words did not change is not narrated again. The lead-in and the
// pause of a cue are not in the key: the engine places them.

import type { Capability } from "@beff/diy";
import { REVISION, type ScriptCue, type Speech, VOICE } from "@beff/aula-narration";

import type { NarratorLike } from "../capabilities.ts";

/** The speech of each narrated cue, by key. */
export interface SpeechStore {
  get(key: string): Promise<Speech | null>;
  put(key: string, speech: Speech): Promise<void>;
}
export type SpeechStoreCapability = Capability<"store", SpeechStore>;

/** The store key of a cue: everything that changes its speech. */
export function cueKey(cue: ScriptCue): string {
  return JSON.stringify({ text: cue.text, speed: cue.speed, voice: VOICE, revision: REVISION });
}
/** The speech of the leading cues of `cues` that `store` has, up to the first one it has not. */
export async function storedSpeeches(store: SpeechStore, cues: readonly ScriptCue[]): Promise<Speech[]> {
  const out: Speech[] = [];
  for (const cue of cues) {
    const speech = await store.get(cueKey(cue));
    if (!speech) break;
    out.push(speech);
  }
  return out;
}

/** The speech of `cue`: from `store`, or narrated with `narrator` and kept in `store`. */
export async function narrateCue(
  narrator: Pick<NarratorLike, "speak">,
  store: SpeechStore,
  cue: ScriptCue,
): Promise<Speech> {
  const key = cueKey(cue);
  const kept = await store.get(key);
  if (kept) return kept;
  const speech = await narrator.speak(cue.text, cue.speed);
  await store.put(key, speech);
  return speech;
}
