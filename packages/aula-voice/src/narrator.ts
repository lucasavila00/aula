// The aula-voice narrator of one thread, with no platform in it: the model loads from the bytes of
// its weight file on the first cue. The CLI (`aulaVoice` of node.ts: the weight file from the model
// cache) and the player's worker pool (aula-player's src/pool/pool-worker.ts: the bytes that the page
// downloaded) make their narrator here, so a cue gives the same bytes in Node and in the browser.

import { type NarrationLanguage, speaks, type Voice } from "@beff/aula";
import { Capabilities } from "@beff/diy";
import type { EngineCapability, EngineClient, Either, G2pCapability, LaziesCapability, PinnedFile } from "aula-engine";
import { textEngine } from "aula-engine";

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
import { VOICES } from "./voices.ts";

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
  model: AulaVoiceTts.AulaVoiceModel;
  speakCue: typeof AulaVoiceTts.speakCue;
  timeCue: typeof AulaVoiceTts.timeCue;
}

/** aula-voice of `language` on aula's engine (aula-voice-tts), with the weight file that `weights`
 * gives. The model loads on the first text, a lazy of `capabilities.lazies`; its import loads only
 * then. The
 * engine speaks each cue (`speakCue`) and times it with the duration predictor alone (`timeCue`). */
function narratorOf(
  capabilities: Capabilities<EngineCapability | G2pCapability | LaziesCapability>,
  weights: () => Promise<Uint8Array>,
  language: NarrationLanguage,
): Narrator {
  /** Loads the engine's speech, what it reads the text of `language` with, and the model. */
  const loaded = capabilities.lazies.async(async (): Promise<Loaded> => {
    const { aulaVoiceModel, speakCue, timeCue } = await import("./aula-voice-tts.ts");
    const engine = await textEngine(capabilities, language);
    return { model: aulaVoiceModel(engine, await weights()), speakCue, timeCue };
  });
  return speechNarrator(
    async (words, text) => {
      const { model, speakCue } = await loaded();
      return speakCue(model, language, words, text);
    },
    async (words, text) => {
      const { model, timeCue } = await loaded();
      return timeCue(model, language, words, text);
    },
  );
}

/** The files that a narrator loads on its first cue: aula-voice's weight file (each voice needs
 * it: aula-voice is the reference and the fallback), and the bytes of a pinned file of the voice.
 * The CLI gets them from the models folder, and the page from its downloads. */
export interface NarratorParts {
  /** The engine of this process or worker (`getEngine` of `EngineCapability`). */
  getEngine: () => Promise<EngineClient>;
  /** The engine with its G2P data (`getG2p` of `G2pCapability`). */
  getG2p: () => Promise<EngineClient>;
  /** The weight file of aula-voice for `language`: the model of that language (`aulaVoiceOf`). */
  aulaVoice(language: NarrationLanguage): Promise<Uint8Array>;
  /** The bytes of the pinned file `file`: the CLI and the page find its place (`hostedFiles` of
   * the engine's `site`) and keep it by its SHA-256. */
  file(file: PinnedFile): Promise<Uint8Array>;
  /** The runtime of the Phonon voices, loaded: the CLI and the page each load its build. */
  phonon(): Promise<PhononRuntime>;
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
 * its memory one time. Each model loads as a lazy of `capabilities.lazies`. */
export function narratorsOf(capabilities: Capabilities<LaziesCapability>, parts: NarratorParts): Pick<Narrators, "of"> {
  const bag = Capabilities.extend(
    capabilities,
    Capabilities.create<EngineCapability | G2pCapability>({ getEngine: parts.getEngine, getG2p: parts.getG2p }),
  );
  const runtime = capabilities.lazies.async(() => parts.phonon());
  const models = new Map<string, PhononModel>();
  const modelOf = (files: readonly PinnedFile[], language: PhononLanguage): PhononModel => {
    const key = files.map((file) => file.sha256).join(" ");
    const found =
      models.get(key) ?? phononModel(capabilities, files, language, { runtime, file: (file) => parts.file(file) });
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
        ? narratorOf(bag, () => parts.aulaVoice(language), language)
        : phononNarrator(bag, voice, voiceFile, modelOf(entry.files.slice(0, 3), phononLanguage(entry.language)), () =>
            of("aula/aula", language),
          ));
    made.set(key, kept);
    return kept;
  };
  return { of };
}
