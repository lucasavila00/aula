// The aula-voice narrator (https://github.com/lucasavila00/aula-voice): the British voice
// UK_George of Ming-3.0-tts, distilled into a small model (about 9.9M parameters, v0.0.9-george,
// head convnext-src) that gives a duration for each token, with one model for each narration
// language. The engine speaks a sentence in one call (`speakSentence` and `timeSentence` of its model):
// the G2P of the language, the token ids, the model, and the word times from the frames of the
// tokens. This module has the raw files of each release. The weight file of each aula voice is pinned in
// the registry of the engine (`Voice.files` of the catalog).

/** A file of a release of aula-voice: its name in the release, its size and its SHA-256. */
export interface ModelFile {
  name: string;
  bytes: number;
  sha256: string;
}

/** The release of aula-voice with the raw model (its model card is MODEL_CARD.md there). */
export const AULA_VOICE_RELEASE = "v0.0.9-george";

/** The raw model of the release: the float32 weights (`model.safetensors`), and the settings. */
export const AULA_VOICE_FILES = {
  model: {
    name: "model.safetensors",
    bytes: 39_746_356,
    sha256: "9230e4d326c3684840c92b5b54df407886b85b6ebe5b5608e80a8ee0fc632441",
  },
  config: {
    name: "config.json",
    bytes: 2916,
    sha256: "973e4c5a13756e81831604f6ed210dca0596214e4f04e437e94e9aac67f71466",
  },
} as const satisfies Record<string, ModelFile>;

/** The URL of a raw file of the release. */
export const aulaVoiceUrl = (file: ModelFile, release: string): string =>
  `https://github.com/lucasavila00/aula-voice/releases/download/${release}/${file.name}`;

/** The release of aula-voice for Brazilian Portuguese: a student of Kokoro `pf_dora`, which reads the
 * phonemes of the neural Portuguese G2P (`"g2p": "aula-pt"` in its `config.json`). */
export const AULA_VOICE_RELEASE_PT = "v0.0.4-pt-br";

/** The raw model of the pt-BR release, beside the English one (`AULA_VOICE_FILES`). */
export const AULA_VOICE_FILES_PT = {
  model: {
    name: "model.safetensors",
    bytes: 39_746_356,
    sha256: "294733cba1169d434dd52e6f00154a0eb2b79e4678471d5b0bf3c9c6e9dc1cdc",
  },
  config: {
    name: "config.json",
    bytes: 2937,
    sha256: "3f27f0132a6438f1f7a59651b0b82a5ce25093c1f994a73e44080435970f84d7",
  },
} as const satisfies Record<string, ModelFile>;

/** The release of aula-voice for Spanish: a student of Kokoro `ef_dora`, which reads the phonemes of the
 * neural Spanish G2P (`"g2p": "aula-es"` in its `config.json`). */
export const AULA_VOICE_RELEASE_ES = "v0.0.5-es-419";

/** The raw model of the Spanish release, beside the English one (`AULA_VOICE_FILES`). */
export const AULA_VOICE_FILES_ES = {
  model: {
    name: "model.safetensors",
    bytes: 39_746_356,
    sha256: "1c4f61f231d268cecf082f048fc8882bc93c77d8b332b84e820858614be5bc1a",
  },
  config: {
    name: "config.json",
    bytes: 2938,
    sha256: "30a3090767b926ad82ddcf1fcd4bec8e5938044edcd59acd6a72bec5e968c3e1",
  },
} as const satisfies Record<string, ModelFile>;
