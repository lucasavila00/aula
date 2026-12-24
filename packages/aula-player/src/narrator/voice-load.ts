// The load of a voice that is not aula-voice in the page (#934): the player shows it with a
// loading indicator and a "Cancel" button. A load starts with the first sentence of the voice, or with
// a pick of the voice in the menu. It has two steps, and the indicator names each one: `download`,
// while the bytes of its files arrive; then `start`, while a worker loads the runtime and the
// model and makes the first answer. It ends with the answer to the first sentence of the voice.

import type { PinnedFile, Voice } from "aula-engine";

/** A voice that loads, by its id and its name: its files download (`received` of `total` bytes),
 * or every file is here and the voice starts. */
export type VoiceLoad =
  | { voice: string; name: string; step: "download"; received: number; total: number }
  | { voice: string; name: string; step: "start" };

/** The loads of the voices of the page. `report` gets each change of the load that shows: null
 * when no voice loads. */
export function voiceLoads(report: (load: VoiceLoad | null | undefined) => void) {
  /** The bytes that arrived of each file, by its SHA-256. */
  const received = new Map<string, number>();
  /** The voices that answered a sentence, by id: they do not load again. */
  const ready = new Set<string>();
  /** The sentences of each voice that run now, by id. */
  const running = new Map<string, number>();
  /** The voice that loads now. */
  let loading: Voice | null | undefined = null;
  /** The load that shows, as JSON: a report only for a change. */
  let shown = "null";
  const show = (): void => {
    let load: VoiceLoad | null | undefined = null;
    if (loading != null) {
      const { id, name, files } = loading;
      const got = files.reduce((sum, file) => sum + (received.get(file.sha256) ?? 0), 0);
      const total = files.reduce((sum, file) => sum + file.bytes, 0);
      load =
        got >= total ? { voice: id, name, step: "start" } : { voice: id, name, step: "download", received: got, total };
    }
    const text = JSON.stringify(load);
    if (text === shown) return;
    shown = text;
    report(load);
  };
  /** Starts the load of `voice`, if it is a Phonon voice that did not answer a sentence yet: aula-voice
   * and the prepared voices have no load to show. */
  const load = (voice: Voice): void => {
    if (voice.family !== "phonon" || ready.has(voice.id) || loading?.id === voice.id) return;
    loading = voice;
    show();
  };
  return {
    /** The viewer picked `voice` in the menu: its load shows from now, before its first sentence. */
    pick: load,
    /** A sentence of `voice` was asked. */
    asked(voice: Voice): void {
      running.set(voice.id, (running.get(voice.id) ?? 0) + 1);
      load(voice);
    },
    /** `bytes` of `file` arrived. */
    progress(file: PinnedFile, bytes: number): void {
      received.set(file.sha256, bytes);
      show();
    },
    /** A sentence of `voice` was answered. */
    answered(voice: Voice): void {
      ready.add(voice.id);
      if (loading?.id !== voice.id) return;
      loading = null;
      show();
    },
    /** A sentence of `voice` ended, with an answer or with none (the build dropped it). When no sentence of
     * the voice runs and none was answered, its load no longer shows. */
    ended(voice: Voice): void {
      const left = Math.max((running.get(voice.id) ?? 0) - 1, 0);
      running.set(voice.id, left);
      if (left > 0 || loading?.id !== voice.id) return;
      loading = null;
      show();
    },
    /** The viewer cancelled the load, or the download of a pick failed: the indicator goes. The
     * files that download go on, so a later choice of the voice uses them. */
    cancel(): void {
      loading = null;
      show();
    },
  };
}
