// The cue task of aula's worker pool (`@beff/aula-video/pool`): one cue of the narration, made
// by the narrator of the worker (one instance of the voice for each worker, loaded on its first
// cue). The main process splits the narration into cues and joins their results in the order of
// the script, so the cues of a video are made in parallel. The task runs the same code on the same
// inputs as one process does, so each cue gives the same bytes on any worker and with any pool
// size. It uses no Node API: the player runs it in a Web Worker of its pool too (#939).

import type { Capabilities, Capability } from "@beff/diy";
import { DEFAULT_NARRATION_LANGUAGE, DEFAULT_VOICE, type NarrationLanguage, type Voice } from "@beff/aula-core";
import type { Either } from "@beff/aula-core/errors";

import type { NoSpokenKind, Timing } from "./aula-voice.ts";
import type { Narrators, TextCue } from "./narrator.ts";
import { processRunStorage, runStorageCapabilities } from "./run-storage.ts";
import type { Speech } from "./tokens.ts";

/** The narrators of the worker of a cue task: one for each voice, loaded on its first cue. */
type NarratorCapability = Capability<"narrator", Pick<Narrators, "of">>;
/** What a cue task uses: the narrator of its worker. */
type CueTaskCapabilities = Capabilities<NarratorCapability>;

/** One cue: the words of a script cue (`ScriptCue.words`), the voice that speaks it, the
 * language of the video it belongs to (absent is English), and the text of the cue (`plain`,
 * `sentences` and `sentencePause`). */
export interface Cue {
  words: readonly string[];
  voice: Voice;
  language: NarrationLanguage;
  text: TextCue;
}

/** The speech of a cue: its samples and its word times. */
export function speak(capabilities: CueTaskCapabilities, cue: Cue): Promise<Speech> {
  return capabilities.narrator.of(cue.voice, cue.language).speak(cue.words, cue.text);
}

/** The clock of a cue, with no samples. */
export function time(capabilities: CueTaskCapabilities, cue: Cue): Promise<Timing> {
  return capabilities.narrator.of(cue.voice, cue.language).time(cue.words, cue.text);
}

/** The clock of a cue for `aula check`: `Left` when it has no spoken sound. The G2P of the cue
 * is kept in the run storage of the worker. */
export function tryTime(capabilities: CueTaskCapabilities, cue: Cue): Promise<Either<NoSpokenKind, Timing>> {
  return capabilities.narrator
    .of(cue.voice, cue.language)
    .tryTime(runStorageCapabilities(processRunStorage), cue.words, cue.text);
}

/** The predicted clock of a cue for `aula check` (#1362): aula-voice's duration predictor alone,
 * whatever the voice of the cue, in the language of the cue. `Left` when it has no spoken sound.
 * The G2P of the cue is kept in the run storage of the worker. */
export function predict(capabilities: CueTaskCapabilities, cue: Cue): Promise<Either<NoSpokenKind, Timing>> {
  return capabilities.narrator
    .of(DEFAULT_VOICE, cue.language)
    .predict(runStorageCapabilities(processRunStorage), cue.words, cue.text);
}

/** Loads aula-voice in the worker (the engine, the G2P data and the model) with no cue: the warm
 * worker of a command runs it before the first cue (`Pool.warm`). Each voice needs aula-voice:
 * it is the reference of the word times and the fallback of the page. It runs the duration
 * predictor alone, so no sound is made for it. The command warms before it reads the root, so
 * it loads the English model: a pt-BR root loads its own model at its first cue. */
export async function prepare(capabilities: CueTaskCapabilities): Promise<void> {
  await capabilities.narrator
    .of(DEFAULT_VOICE, DEFAULT_NARRATION_LANGUAGE)
    .predict(runStorageCapabilities(processRunStorage), ["Ready."], {
      plain: ["Ready."],
      sentences: [0],
      sentencePause: 0,
    });
}
