// The aula-voice narrator of one thread, with no platform in it: the model loads from the bytes of
// its weight file on the first cue. The CLI (`aulaVoice` of node.ts: the weight file from the model
// cache) and the player's worker pool (aula-player's src/pool/pool-worker.ts: the bytes that the page
// downloaded) make their narrator here, so a cue gives the same bytes in Node and in the browser.

import { type NarrationLanguage, speaks, type Voice } from "@beff/aula";
import type { EngineClient, Either } from "aula-engine";
import { initText } from "aula-engine";

import type { NoSpokenKind, Timing } from "./aula-voice.ts";
import type * as AulaVoiceTts from "./aula-voice-tts.ts";
import { speechNarrator } from "./speech-narrator.ts";
import {
  type PhononLanguage,
  phononLanguage,
  type PhononModel,
  type PhononRuntime,
  phononModel,
  phononNarrator,
} from "./phonon.ts";
import { type PinnedFile, VOICES } from "./voices.ts";

/** Speech of one cue: mono samples at `sampleRate`, and its clock in samples from its start (the
 * engine paces it). */
export interface Speech {
  samples: Float32Array;
  sampleRate: number;
  /** The sample where each word of the cue starts. */
  words: number[];
  /** The number of words that the narrator spoke (the runs of its phonemes with a sound): a
   * number is its words. */
  spoken?: number | null | undefined;
  /** The sample where the samples of each sentence of the cue start: before the first sound of
   * the sentence, with its margin. A wait for the first word of a sentence goes there. Null for
   * a narrator that keeps no margins (a fake of the tests): then a wait goes at its word, and at
   * the start of the speech for the first word. */
  sentences: number[] | null | undefined;
  /** The sample of the first sound of each sentence. Null as `sentences`. */
  sounds?: number[] | null | undefined;
  /** How long the narrator took to make this speech, on the clock of its worker, in seconds
   * (#1394). Absent for the first speech of a narrator (it loads the model), for a kept speech that
   * is given again, and with no clock (the CLI). A Phonon speech has the measure of its reference
   * too: the work and the length of the aula-voice speech of the same cue, made in the same call
   * (absent when the reference was a kept speech). */
  work?: { seconds: number; reference?: { work: number; seconds: number } | null | undefined } | null | undefined;
}

/** How a cue is paced: the first word of each sentence (`ScriptCue.sentences`), and the seconds
 * from the last sound of a sentence to the first sound of the next (`ScriptCue.sentencePause`). */
export interface SentencePace {
  sentences: ArrayLike<number>;
  sentencePause: number;
}

/** The engine's text of the cue `words` at the pace `pace`. */
export const cueText = (
  words: readonly string[],
  pace: SentencePace,
): { words: string[]; sentences: Uint32Array; sentencePause: number } => ({
  words: [...words],
  sentences: Uint32Array.from(pace.sentences),
  sentencePause: pace.sentencePause,
});

/** The text of a cue beside its words: `plain`, `sentences` and `sentencePause` of the script
 * cue. A voice that reads text (#934) speaks `plain`; aula-voice reads the phonemes of `words`.
 * Each voice paces the sentences (`SentencePace`). */
export interface TextCue extends SentencePace {
  plain: readonly string[];
}

/** A narrator: the speech of a cue, and its clock (`speechNarrator`). Each family of voices gives one
 * (`narrator`). The speech has no silence before its first sound or after its last sound, and
 * `text.sentencePause` seconds from the last sound of a sentence to the first sound of the next. */
export interface Narrator {
  /** The audio and the word times of `words` (the words of a cue, `ScriptCue.words`). */
  speak(words: readonly string[], text: TextCue): Promise<Speech>;
  /** The word times and the length of `words`: the clock of `speak`, read from its speech. */
  time(words: readonly string[], text: TextCue): Promise<Timing>;
  /** Like `time`, as an Either: `Left` when the cue has no phonemes or no spoken sound. `aula
   * check` branches on this so it can report `cue-no-spoken` without a catch. */
  tryTime(words: readonly string[], text: TextCue): Promise<Either<NoSpokenKind, Timing>>;
  /** Like `tryTime`, on the predicted clock (#1362): the word times and the length of `words` from
   * aula-voice's duration predictor alone, with no sound and with no other voice (a Phonon
   * narrator gives the clock of its reference, aula-voice). `aula check`, `aula timeline` and
   * `aula preview` time every cue with it, whatever the voice of the run (#1384). Its clock has
   * the G2P of the cue for the notes of `aula check` (`Timing.cue`). */
  predict(words: readonly string[], text: TextCue): Promise<Either<NoSpokenKind, Timing>>;
}

/** The model of aula-voice and the calls that speak with it, loaded. */
interface Loaded {
  engine: EngineClient;
  model: AulaVoiceTts.AulaVoiceModel;
  speakCue: typeof AulaVoiceTts.speakCue;
  timeCue: typeof AulaVoiceTts.timeCue;
}

/** aula-voice of `language` on aula's engine (aula-voice-tts), with the weight file that `weights`
 * gives. The model loads on the first text; its import loads only then. The engine speaks each
 * cue (`speakCue`) and times it with the duration predictor alone (`timeCue`). */
function narratorOf(
  getEngine: NarratorParts["getEngine"],
  weights: () => Promise<Uint8Array>,
  language: NarrationLanguage,
  now: NarratorParts["now"],
): Narrator {
  let loading: Promise<Loaded> | null | undefined = null;
  /** Loads the engine's speech, what it reads the text of `language` with, and the model. */
  async function load(): Promise<Loaded> {
    const { aulaVoiceModel, speakCue, timeCue } = await import("./aula-voice-tts.ts");
    const engine = await getEngine();
    await initText(engine, language);
    return { engine, model: aulaVoiceModel(engine, await weights()), speakCue, timeCue };
  }
  const loaded = (): Promise<Loaded> => (loading ??= load());
  return speechNarrator(
    async (words, text) => {
      const { engine, model, speakCue } = await loaded();
      return speakCue(engine, model, language, words, text);
    },
    async (words, text) => {
      const { engine, model, timeCue } = await loaded();
      return timeCue(engine, model, language, words, text);
    },
    now,
  );
}

/** The files that a narrator loads on its first cue: aula-voice's weight file (each voice needs
 * it: aula-voice is the reference and the fallback), and the bytes of a pinned file of the voice.
 * The CLI gets them from the models folder, and the page from its downloads. */
export interface NarratorParts {
  /** The engine of this process or worker (`getEngine` of `EngineCapability`). */
  getEngine: () => Promise<EngineClient>;
  /** The weight file of aula-voice for `language`: the model of that language (`aulaVoiceOf`). */
  aulaVoice(language: NarrationLanguage): Promise<Uint8Array>;
  file(file: PinnedFile): Promise<Uint8Array>;
  /** The runtime of the Phonon voices, loaded: the CLI and the page each load its build. */
  phonon(): Promise<PhononRuntime>;
  /** The clock of the worker, in milliseconds: each speech then has the seconds of its work
   * (`Speech.work`, #1394). The page's workers give it; the CLI gives none. */
  now?: (() => number) | null | undefined;
}

/** A file of a voice that could not be had: its URL, the HTTP status (null when the answer came
 * but its bytes are wrong) and the reason. */
export interface VoiceDownload {
  url: string;
  status: number | null | undefined;
  reason: string;
}

/** The narrators of one process: the CLI makes them one time and asks for the narrator of each
 * project's voice. */
export interface Narrators {
  /** The narrator of `voice` speaking `language` (`"en"` by default): `aula/aula` is a voice
   * of every language, and the language gives its model and its G2P (#1429). */
  of(voice: Voice, language: NarrationLanguage): Narrator;
  /** Gets the files of `voice` speaking `language` and of aula-voice into the models folder, and
   * checks their size and SHA-256. A Left is the file that could not be had: `aula` reports it as
   * `voice-download` at the project's AulaVideo call. */
  files(voice: Voice, language: NarrationLanguage): Promise<Either<VoiceDownload, void>>;
}

/** The narrators of the one narrator `given`, for each voice: for tests with a fake narrator. */
export function oneNarrator(given: Narrator): Narrators {
  return { of: () => given, files: () => Promise.resolve({ _tag: "Right", right: undefined }) };
}

/** The narrators of one worker, with the files that `parts` gives: one for each voice, made on its
 * first use. The Phonon voices share one runtime, and the voices of one model share that model
 * (`phononModel`): the runtime loads one time in a worker, and the weights of each model are in
 * its memory one time. */
export function narratorsOf(parts: NarratorParts): Pick<Narrators, "of"> {
  let runtime: Promise<PhononRuntime> | undefined | null;
  const models = new Map<string, PhononModel>();
  const modelOf = (files: readonly PinnedFile[], language: PhononLanguage): PhononModel => {
    const key = files.map((file) => file.path).join(" ");
    const found =
      models.get(key) ??
      phononModel(files, language, { runtime: () => (runtime ??= parts.phonon()), file: (file) => parts.file(file) });
    models.set(key, found);
    return found;
  };
  const made = new Map<string, Narrator>();
  const of = (voice: Voice, language: NarrationLanguage): Narrator => {
    const entry = VOICES[voice];
    const voiceFile = entry.files[3];
    // A Phonon voice speaks the language of its model only (#1438, #1418).
    if (!speaks(voice, language)) {
      throw new Error(`the voice ${voice} cannot speak ${language}: give a voice of ${language}`);
    }
    const key = `${voice}\0${language}`;
    const kept =
      made.get(key) ??
      (entry.provider === "aula" || !voiceFile
        ? narratorOf(parts.getEngine, () => parts.aulaVoice(language), language, parts.now)
        : phononNarrator(
            parts.getEngine,
            voice,
            voiceFile,
            modelOf(entry.files.slice(0, 3), phononLanguage(entry.language)),
            () => of("aula/aula", language),
            parts.now,
          ));
    made.set(key, kept);
    return kept;
  };
  return { of };
}
