// The load of a voice that is not aula-voice in the page (#934): the player shows it with a
// loading indicator and a "Cancel" button. A load starts with the first cue of the voice, counts
// the bytes of its files as they arrive, and ends with the answer to that first cue (the worker
// has the files, the runtime and the model then).

import type { Voice } from "@beff/aula-core";
import { type PinnedFile, VOICES } from "@beff/aula-narration";

/** A voice that loads: its bytes that arrived, and the bytes of its files. */
export interface VoiceLoad {
  voice: Voice;
  received: number;
  total: number;
}

/** The loads of the voices of the page. `report` gets each change of the load that shows: null
 * when no voice loads. */
export function voiceLoads(report: (load: VoiceLoad | null) => void) {
  /** The bytes that arrived of each file, by its path. */
  const received = new Map<string, number>();
  /** The voices that answered a cue: they do not load again. */
  const ready = new Set<Voice>();
  /** The voice that loads now. */
  let loading: Voice | null = null;
  const show = (): void => {
    if (loading === null) {
      report(null);
      return;
    }
    const { files } = VOICES[loading];
    const got = files.reduce((sum, file) => sum + (received.get(file.path) ?? 0), 0);
    const total = files.reduce((sum, file) => sum + file.bytes, 0);
    report({ voice: loading, received: got, total });
  };
  /** The listeners of the bytes that arrive (`watch`). */
  const watchers = new Set<(received: (files: readonly PinnedFile[]) => number) => void>();
  const of = (files: readonly PinnedFile[]): number =>
    files.reduce((sum, file) => sum + (received.get(file.path) ?? 0), 0);
  return {
    /** Calls `listener` with the bytes of the files that arrived, at each change; the result
     * stops it. */
    watch(listener: (received: (files: readonly PinnedFile[]) => number) => void): () => void {
      watchers.add(listener);
      return () => {
        watchers.delete(listener);
      };
    },
    /** A cue of `voice` was asked. */
    asked(voice: Voice): void {
      if (VOICES[voice].family === "aula-voice" || ready.has(voice) || loading === voice) return;
      loading = voice;
      show();
    },
    /** `bytes` of `file` arrived. */
    progress(file: PinnedFile, bytes: number): void {
      received.set(file.path, bytes);
      for (const listener of watchers) listener(of);
      if (loading !== null) show();
    },
    /** A cue of `voice` was answered. */
    answered(voice: Voice): void {
      ready.add(voice);
      if (loading !== voice) return;
      loading = null;
      show();
    },
    /** A cue of `voice` ended with no answer (the build dropped it): its load no longer shows. */
    ended(voice: Voice): void {
      if (loading !== voice) return;
      loading = null;
      show();
    },
    /** The viewer cancelled the load: the indicator goes. The files that download go on, so a
     * later choice of the voice uses them. */
    cancel(): void {
      loading = null;
      show();
    },
  };
}
