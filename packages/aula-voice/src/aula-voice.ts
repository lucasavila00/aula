// The aula-voice narrator (https://github.com/lucasavila00/aula-voice): Kokoro v1.0's British
// voice bf_emma, distilled into a small model (about 8.5M parameters, v0.2.13, head convnext-src)
// that gives a duration for each token, with one model for each narration language. The engine
// speaks a cue in one call (`speakCue` and `timeCue` of `aula-voice-tts.ts`): the G2P of the
// language, the token batches, the model, the word times from the frames of the tokens, and the
// pace. This module has the pinned files of each language and the clock of a cue.

import { DEFAULT_NARRATION_LANGUAGE, type NarrationLanguage } from "@beff/aula";

import type { AssetFile } from "./assets.ts";

/** The G2P of a cue for the notes of `aula check` (the engine's `cue-phonemes`): the phonemes of
 * the cue, the phonemes of each word alone, and the words that no dictionary has (only English
 * names them). */
interface CuePhonemes {
  phonemes: string;
  alone: string[];
  unknowns: string[];
}

/** The clock of one cue with no audio: the length of its speech, in samples at `sampleRate`,
 * and the sample where each of its words starts, or null for an estimate with no word times. */
export interface Timing {
  samples: number;
  sampleRate: number;
  words: number[] | null | undefined;
  /** The number of words that the narrator speaks (`spokenWords` of the phonemes of the cue):
   * a number is its words. None for an estimate. */
  spoken?: number | null | undefined;
  /** The G2P of this cue when `predict` timed it: the notes of `aula check` take this value. */
  cue?: CuePhonemes | null | undefined;
  /** The aula-voice clock of the same cue, set when the voice is not aula-voice: word times only,
   * so a Phonon cue brings both its clocks back in one result (#1365). */
  reference?: Timing | null | undefined;
  /** The start of the samples of each sentence (`Speech.sentences`). Null for an estimate. */
  sentences: number[] | null | undefined;
  /** The first sound of each sentence (`Speech.sounds`). Null for an estimate. */
  sounds?: number[] | null | undefined;
}

/** Why the engine has no speech for a cue: no phonemes, or phonemes with no sound. */
export type NoSpokenKind = "no-phonemes" | "no-spoken";

/** A file of the pinned model: its name, its size and its SHA-256. */
export type ModelFile = AssetFile;

/** The release of aula-voice with the raw model (its model card is MODEL_CARD.md there). */
export const AULA_VOICE_RELEASE = "v0.2.13";

/** The raw model of the release: the float32 weights (`model.safetensors`), and the settings.
 * The release also has an f16 file, but its audio is far from that of the float32 model (about
 * 20 dB SNR median), so aula uses the float32 file. */
export const AULA_VOICE_FILES = {
  model: {
    path: "model.safetensors",
    bytes: 34_108_276,
    sha256: "5cd8dfa5950c5224dc0cf44ee6563ec51f4b82fb91460563182ef6412b7f8a5f",
  },
  config: {
    path: "config.json",
    bytes: 2319,
    sha256: "aafcc3885a3679c9c2de5530cca3af5407492bc77ef29b81e0ccf655097ce01a",
  },
} as const satisfies Record<string, ModelFile>;

/** The engine's weight file that is made from the raw model (`tts.weightFile` of the engine).
 * The conversion gives the same bytes on every machine, so its SHA-256 is pinned:
 * tts-tests/test/release.test.ts makes the file from the release's `model.safetensors` and
 * `config.json` and checks it. All its tensors are float32. The CLI and the page download this
 * file from `AULA_VOICE_HOST` (#956). */
export const AULA_VOICE_WEIGHTS: ModelFile = {
  path: "aula-voice.avw",
  bytes: 34_099_104,
  sha256: "62dc1918e2c0124c673400985ff139ae98705583cc57f2b019b0cdd62c4c042f",
};

/** The host of aula-voice's weight file: the asset host (`aula.lucasavila.com`), which holds the file of the release `models-avw-62dc1918`. */
export const AULA_VOICE_HOST = "https://aula.lucasavila.com/aula-voice/models/aula-voice/";

/** The URL of a raw file of the release. */
export const aulaVoiceUrl = (file: ModelFile, release: string): string =>
  `https://github.com/lucasavila00/aula-voice/releases/download/${release}/${file.path}`;

/** The release of aula-voice for Brazilian Portuguese (#1429): the v0.2.13 student with no change,
 * trained from zero on Kokoro `pf_dora` (25.37 h) at step 70,000. Its `config.json` has
 * `"language": "pt-BR"` in `student_config`, a setting the engine does not use (`NOT_USED` of
 * crates/aula-voice-tts/src/config.rs): the weight file is already per-language. */
export const AULA_VOICE_RELEASE_PT = "v0.0.1-pt-br";

/** The raw model of the pt-BR release, beside the English one (`AULA_VOICE_FILES`). */
export const AULA_VOICE_FILES_PT = {
  model: {
    path: "model.safetensors",
    bytes: 34_108_276,
    sha256: "28c5436c99b6e45f44fb8dea93e77b6d483d365d5119af1222caa54cd9d84eb0",
  },
  config: {
    path: "config.json",
    bytes: 2312,
    sha256: "86e8c156a2b0cbc7a6afaf3545e23b84f650f5f78007ea8786b9583445a3e991",
  },
} as const satisfies Record<string, ModelFile>;

/** The engine's weight file of the pt-BR model (`tts.weightFile`), beside
 * `AULA_VOICE_WEIGHTS`: tts-tests/test/release.test.ts makes it from the pt-BR raw files and
 * checks it against the release's ONNX export. */
export const AULA_VOICE_WEIGHTS_PT: ModelFile = {
  path: "aula-voice.avw",
  bytes: 34_099_104,
  sha256: "6d322126e41cbc04151633d312d9e6d16d56a98fc704ff8005f2eff59587d1ea",
};

/** The host of the pt-BR weight file: the asset host (`aula.lucasavila.com`). */
export const AULA_VOICE_HOST_PT = "https://aula.lucasavila.com/aula-voice/models/aula-voice-pt-br/";

/** The release of aula-voice for Spanish (#1418): the v0.2.13 student with no
 * change, trained from zero on Kokoro `ef_dora` (28.36 h) at step 90,000. Its
 * `config.json` has a `language` in `student_config`, a setting the engine does not use
 * (`NOT_USED` of crates/aula-voice-tts/src/config.rs). */
export const AULA_VOICE_RELEASE_ES = "v0.0.2-es-419";

/** The raw model of the Spanish release, beside the English one (`AULA_VOICE_FILES`). */
export const AULA_VOICE_FILES_ES = {
  model: {
    path: "model.safetensors",
    bytes: 34_108_276,
    sha256: "b758896613bca8f22508a0262f34a3979497d194b847a90a4573dd3bf678ea50",
  },
  config: {
    path: "config.json",
    bytes: 2313,
    sha256: "7e121a941ae926d01a15c9e46bfd4feb977f2dbc27e0c6510e196f816738a77a",
  },
} as const satisfies Record<string, ModelFile>;

/** The engine's weight file of the Spanish model (`tts.weightFile`), beside
 * `AULA_VOICE_WEIGHTS`: tts-tests/test/release.test.ts makes it from the Spanish raw files and
 * checks it against the release's ONNX export. */
export const AULA_VOICE_WEIGHTS_ES: ModelFile = {
  path: "aula-voice.avw",
  bytes: 34_099_104,
  sha256: "61bb1e4db2a17cd1305a54ffdb28a9072b01a56fd05e1bce720b2461b141b2e4",
};

/** The host of the Spanish weight file: the asset host (`aula.lucasavila.com`), which holds the file of the release `models-avw-61bb1e4d`. */
export const AULA_VOICE_HOST_ES = "https://aula.lucasavila.com/aula-voice/models/aula-voice-es-419/";

/** One narration language's aula-voice: its weight file and host. Every language has its own
 * aula-voice: a video never speaks with the model of another language. Dispatch on a language is
 * a lookup in `LANGUAGE_PIPES`, never a branch on its tag: a new language is a new row here (and
 * in `NARRATION_LANGUAGES` of `aula-engine`). The engine reads the language of a cue
 * (`setNarrationLanguage`). */
export interface LanguagePipe {
  aulaVoice: { file: ModelFile; host: string };
}

/** The aula-voice of each narration language, by tag. */
export const LANGUAGE_PIPES: Readonly<Record<NarrationLanguage, LanguagePipe>> = {
  en: { aulaVoice: { file: AULA_VOICE_WEIGHTS, host: AULA_VOICE_HOST } },
  "pt-BR": { aulaVoice: { file: AULA_VOICE_WEIGHTS_PT, host: AULA_VOICE_HOST_PT } },
  es: { aulaVoice: { file: AULA_VOICE_WEIGHTS_ES, host: AULA_VOICE_HOST_ES } },
};

/** The pipeline data of `language`: its row of `LANGUAGE_PIPES`, or the default language's row
 * for a tag the table does not declare (the terminal fallback of every registry). */
export function languagePipe(language: NarrationLanguage): LanguagePipe {
  return LANGUAGE_PIPES[language] ?? LANGUAGE_PIPES[DEFAULT_NARRATION_LANGUAGE];
}

/** The aula-voice weight file and host of `language`: its row's pin. */
export function aulaVoiceOf(language: NarrationLanguage): { file: ModelFile; host: string } {
  return languagePipe(language).aulaVoice;
}

/** The pinned weight files of the languages, each once: every file a warm-up or a server may
 * have to serve. */
export const AULA_VOICE_WEIGHT_FILES: readonly ModelFile[] = [
  ...new Map(
    Object.values(LANGUAGE_PIPES)
      .map((pipe) => pipe.aulaVoice.file)
      .map((file) => [file.sha256, file] as const),
  ).values(),
];
