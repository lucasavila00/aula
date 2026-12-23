// The aula-voice narrator (https://github.com/lucasavila00/aula-voice): the British voice
// UK_George of Ming-3.0-tts, distilled into a small model (about 8.5M parameters, v0.0.4-george,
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
export const AULA_VOICE_RELEASE = "v0.0.4-george";

/** The raw model of the release: the float32 weights (`model.safetensors`), and the settings. */
export const AULA_VOICE_FILES = {
  model: {
    name: "model.safetensors",
    bytes: 34_108_276,
    sha256: "4a59824f4a63f6a92f9c9cde57948e4049e4b504a6d5c0ee143b6a103bfc6b80",
  },
  config: {
    name: "config.json",
    bytes: 2390,
    sha256: "5626cc600b2b6c35fb7f4621a0f9fd74aae07396a89ae9543d356856ddfb2ad8",
  },
} as const satisfies Record<string, ModelFile>;

/** The URL of a raw file of the release. */
export const aulaVoiceUrl = (file: ModelFile, release: string): string =>
  `https://github.com/lucasavila00/aula-voice/releases/download/${release}/${file.name}`;

/** The release of aula-voice for Brazilian Portuguese: a student of Kokoro `pf_dora`, which reads the
 * phonemes of the neural Portuguese G2P (`"g2p": "aula-pt"` in its `config.json`). */
export const AULA_VOICE_RELEASE_PT = "v0.0.2-pt-br";

/** The raw model of the pt-BR release, beside the English one (`AULA_VOICE_FILES`). */
export const AULA_VOICE_FILES_PT = {
  model: {
    name: "model.safetensors",
    bytes: 34_108_276,
    sha256: "b2bcfc236de45dd9e4bceb4d240132dc9288daacc19a519bbdf0e230df5a7172",
  },
  config: {
    name: "config.json",
    bytes: 2412,
    sha256: "18ba0b55d3dc8eabb8b652e09ec49a28a06d9c784cabff803ba48abe5148662c",
  },
} as const satisfies Record<string, ModelFile>;

/** The release of aula-voice for Spanish: a student of Kokoro `ef_dora`, which reads the phonemes of the
 * neural Spanish G2P (`"g2p": "aula-es"` in its `config.json`). */
export const AULA_VOICE_RELEASE_ES = "v0.0.3-es-419";

/** The raw model of the Spanish release, beside the English one (`AULA_VOICE_FILES`). */
export const AULA_VOICE_FILES_ES = {
  model: {
    name: "model.safetensors",
    bytes: 34_108_276,
    sha256: "0746fb5435dbfff535854bccb3c459293b565152188b3abff4fff39e846f794c",
  },
  config: {
    name: "config.json",
    bytes: 2413,
    sha256: "b6ce604b96cc6ed3dd496c086641fe4235b5f1ad324b6ef8d29e15a990260328",
  },
} as const satisfies Record<string, ModelFile>;
