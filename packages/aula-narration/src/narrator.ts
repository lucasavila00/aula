// The aula-voice narrator of one thread, with no platform in it: the model loads from the bytes of
// its weight file on the first cue. The CLI (`aulaVoice` of node.ts: the weight file from the model
// cache) and the player's worker pool (aula-app's src/pool/pool-worker.ts: the bytes that the page
// downloaded) make their narrator here, so a cue gives the same bytes in Node and in the browser.

import type { Capabilities } from "@beff/diy";
import { type NarrationLanguage, speaks, type Voice } from "@beff/aula-core";
import type { Either } from "@beff/aula-core/errors";
import { initG2p } from "@beff/aula-core/run";

import {
  type AulaVoiceParts,
  cuePhonemesFor,
  type NoSpokenKind,
  predictAulaVoice,
  speakAulaVoice,
  type Timing,
} from "./aula-voice.ts";
import { speechNarrator } from "./speech-narrator.ts";
import type { SentencePace } from "./pace.ts";
import { britishPhonemizer, portuguesePhonemizer, spanishPhonemizer } from "./phonemize.ts";
import type { RunStorageCapability } from "./run-storage.ts";
import type { Phonemize, Speech } from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";
import {
  type PhononLanguage,
  phononLanguage,
  type PhononModel,
  type PhononRuntime,
  phononModel,
  phononNarrator,
} from "./phonon.ts";
import { type PinnedFile, VOICES } from "./voices.ts";

export type { PhononRuntime } from "./phonon.ts";

/** The phonemizer of the narrator and of the token path: misaki, in the engine, with Kokoro's
 * token table. */
export const phonemize = britishPhonemizer(new Set(KOKORO_VOCAB.keys()), {});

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
   * check` branches on this so it can report `cue-no-spoken` without a catch. Pass diy
   * `runStorage` so G2P of the same cue text can reuse a pure in-memory value. */
  tryTime(
    capabilities: Capabilities<RunStorageCapability>,
    words: readonly string[],
    text: TextCue,
  ): Promise<Either<NoSpokenKind, Timing>>;
  /** Like `tryTime`, on the predicted clock (#1362): the word times and the length of `words` from
   * aula-voice's duration predictor alone, with no sound and with no other voice (a Phonon
   * narrator gives the clock of its reference, aula-voice). `aula check`, `aula timeline` and
   * `aula preview` time every cue with it, whatever the voice of the run (#1384). */
  predict(
    capabilities: Capabilities<RunStorageCapability>,
    words: readonly string[],
    text: TextCue,
  ): Promise<Either<NoSpokenKind, Timing>>;
}

/** aula-voice on aula's engine (aula-tts), with the weight file that `weights` gives. The model
 * loads on the first text; its import loads only then. Its `tryTime` adds the cue phonemes of
 * `aula check` (built only for `tryTime`, in the run storage of the caller) to the clock of its
 * kept speech: one layout serves `speak`, `time` and `tryTime` (#1365). Its `predict` is
 * `predictAulaVoice` as it is (#1362). */
export function narratorOf(
  weights: () => Promise<Uint8Array>,
  phonemizeOf: Phonemize,
  language: NarrationLanguage,
): Narrator {
  let loading: Promise<AulaVoiceParts> | null | undefined = null;
  /** Loads the voice model and its G2P data. */
  async function loadParts(): Promise<AulaVoiceParts> {
    const { aulaVoiceModel } = await import("./aula-voice-tts.ts");
    // `tryTime` reads the G2P of the cue from the engine: its data loads with the model.
    await initG2p();
    return { model: await aulaVoiceModel(await weights()), phonemize: phonemizeOf, language };
  }
  const parts = (): Promise<AulaVoiceParts> => (loading ??= loadParts());
  const base = speechNarrator(
    async (words, text) => speakAulaVoice(await parts(), words, text),
    async (runStorage, words, text) => predictAulaVoice(runStorage, await parts(), words, text),
  );
  return {
    ...base,
    tryTime: async (storage, words, text) => {
      const timed = await base.tryTime(storage, words, text);
      if (timed._tag === "Left") return timed;
      // A pt-BR or an es-419 cue has no English cue phonemes for the notes of `aula check`
      // (#1429, #1418).
      if (language === "pt-BR" || language === "es-419") return timed;
      return { _tag: "Right", right: { ...timed.right, cue: cuePhonemesFor(storage, words) } };
    },
  };
}

/** The files that a narrator loads on its first cue: aula-voice's weight file (each voice needs
 * it: aula-voice is the reference and the fallback), and the bytes of a pinned file of the voice.
 * The CLI gets them from the models folder, and the page from its downloads. */
export interface NarratorParts {
  /** The weight file of aula-voice for `language`: the English model, or the pt-BR one (the
   * `es-419` model is pinned with #1418 section 4; until then `es-419` has no weight file of its
   * own). */
  aulaVoice(language: NarrationLanguage): Promise<Uint8Array>;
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
   * of every language, and the language gives its model and its phonemizer (#1429). */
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
        ? narratorOf(
            () => parts.aulaVoice(language),
            language === "pt-BR"
              ? portuguesePhonemizer(new Set(KOKORO_VOCAB.keys()), {})
              : language === "es-419"
                ? spanishPhonemizer(new Set(KOKORO_VOCAB.keys()), {})
                : phonemize,
            language,
          )
        : phononNarrator(voice, voiceFile, modelOf(entry.files.slice(0, 3), phononLanguage(entry.language)), () =>
            of("aula/aula", language),
          ));
    made.set(key, kept);
    return kept;
  };
  return { of };
}
