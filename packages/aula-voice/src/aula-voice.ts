// The aula-voice narrator (https://github.com/lucasavila00/aula-voice): the British voice
// UK_George of Ming-3.0-tts, distilled into a small model (about 8.5M parameters, v0.0.2-george,
// head convnext-src) that gives a duration for each token, with one model for each narration
// language. The engine speaks a cue in one call (`speakCue` and `timeCue` of `aula-voice-tts.ts`):
// the G2P of the language, the token batches, the model, the word times from the frames of the
// tokens, and the pace. This module has the raw files of each release and the clock of a cue. The
// weight file of each aula voice is pinned in the registry of the engine (`Voice.files` of the
// catalog).

import type { KeptClock, KeptTiming as GeneratedTiming, NoSpeech } from "aula-engine";

/** The clock of one cue with no audio, as the engine keeps it (`KeptClock`). */
export type Timing = KeptClock;
/** The clock of one cue, or `no-speech` when it has no phonemes or no spoken sound. */
export type SpeechTiming = GeneratedTiming;
/** Why the engine has no speech for a cue: no phonemes, or phonemes with no sound. */
export type NoSpokenKind = NoSpeech;

/** A file of a release of aula-voice: its name in the release, its size and its SHA-256. */
export interface ModelFile {
  name: string;
  bytes: number;
  sha256: string;
}

/** The release of aula-voice with the raw model (its model card is MODEL_CARD.md there). */
export const AULA_VOICE_RELEASE = "v0.0.2-george";

/** The raw model of the release: the float32 weights (`model.safetensors`), and the settings. */
export const AULA_VOICE_FILES = {
  model: {
    name: "model.safetensors",
    bytes: 34_108_276,
    sha256: "e929b3b5c0e84ee5b7e3fbb86c68ca99c620d052ccbd01ba950f424139f7e6f1",
  },
  config: {
    name: "config.json",
    bytes: 2343,
    sha256: "7b150c260308e57b75a2da36a8662893c71498638cb5cd18122b1e5ca5c2578f",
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
