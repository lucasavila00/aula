// The aula-voice narrator (https://github.com/lucasavila00/aula-voice): Kokoro v1.0's British
// voice bf_emma, distilled into a small model (about 8.5M parameters, v0.2.13, head convnext-src)
// that gives a duration for each token, with one model for each narration language. The engine
// speaks a cue in one call (`speakCue` and `timeCue` of `aula-voice-tts.ts`): the G2P of the
// language, the token batches, the model, the word times from the frames of the tokens, and the
// pace. This module has the raw files of each release and the clock of a cue. The weight file of
// each language is pinned in the registry of the engine (`LanguageInfo.aulaVoice` of the catalog).

import type { CuePhonemes } from "aula-engine";

/** The clock of one cue with no audio: the length of its speech, in samples at `sampleRate`,
 * and the sample where each of its words starts, or null for an estimate with no word times. */
export interface Timing {
  samples: number;
  sampleRate: number;
  words: number[] | null | undefined;
  /** The number of words that the narrator speaks (`spokenWords` of the phonemes of the cue):
   * a number is its words. None for an estimate. */
  spoken?: number | null | undefined;
  /** The G2P of this cue when `predict` timed it (the engine's `cue-phonemes`): the notes of
   * `aula check` take this value. */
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

/** A file of a release of aula-voice: its name in the release, its size and its SHA-256. */
export interface ModelFile {
  name: string;
  bytes: number;
  sha256: string;
}

/** The release of aula-voice with the raw model (its model card is MODEL_CARD.md there). */
export const AULA_VOICE_RELEASE = "v0.2.13";

/** The raw model of the release: the float32 weights (`model.safetensors`), and the settings.
 * The release also has an f16 file, but its audio is far from that of the float32 model (about
 * 20 dB SNR median), so aula uses the float32 file. */
export const AULA_VOICE_FILES = {
  model: {
    name: "model.safetensors",
    bytes: 34_108_276,
    sha256: "5cd8dfa5950c5224dc0cf44ee6563ec51f4b82fb91460563182ef6412b7f8a5f",
  },
  config: {
    name: "config.json",
    bytes: 2319,
    sha256: "aafcc3885a3679c9c2de5530cca3af5407492bc77ef29b81e0ccf655097ce01a",
  },
} as const satisfies Record<string, ModelFile>;

/** The URL of a raw file of the release. */
export const aulaVoiceUrl = (file: ModelFile, release: string): string =>
  `https://github.com/lucasavila00/aula-voice/releases/download/${release}/${file.name}`;

/** The release of aula-voice for Brazilian Portuguese (#1429): the v0.2.13 student with no change,
 * trained from zero on Kokoro `pf_dora` (25.37 h) at step 70,000. Its `config.json` has
 * `"language": "pt-BR"` in `student_config`, a setting the engine does not use (`NOT_USED` of
 * crates/aula-voice-tts/src/config.rs): the weight file is already per-language. */
export const AULA_VOICE_RELEASE_PT = "v0.0.1-pt-br";

/** The raw model of the pt-BR release, beside the English one (`AULA_VOICE_FILES`). */
export const AULA_VOICE_FILES_PT = {
  model: {
    name: "model.safetensors",
    bytes: 34_108_276,
    sha256: "28c5436c99b6e45f44fb8dea93e77b6d483d365d5119af1222caa54cd9d84eb0",
  },
  config: {
    name: "config.json",
    bytes: 2312,
    sha256: "86e8c156a2b0cbc7a6afaf3545e23b84f650f5f78007ea8786b9583445a3e991",
  },
} as const satisfies Record<string, ModelFile>;

/** The release of aula-voice for Spanish (#1418): the v0.2.13 student with no
 * change, trained from zero on Kokoro `ef_dora` (28.36 h) at step 90,000. Its
 * `config.json` has a `language` in `student_config`, a setting the engine does not use
 * (`NOT_USED` of crates/aula-voice-tts/src/config.rs). */
export const AULA_VOICE_RELEASE_ES = "v0.0.2-es-419";

/** The raw model of the Spanish release, beside the English one (`AULA_VOICE_FILES`). */
export const AULA_VOICE_FILES_ES = {
  model: {
    name: "model.safetensors",
    bytes: 34_108_276,
    sha256: "b758896613bca8f22508a0262f34a3979497d194b847a90a4573dd3bf678ea50",
  },
  config: {
    name: "config.json",
    bytes: 2313,
    sha256: "7e121a941ae926d01a15c9e46bfd4feb977f2dbc27e0c6510e196f816738a77a",
  },
} as const satisfies Record<string, ModelFile>;
