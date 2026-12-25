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
export const AULA_VOICE_RELEASE_PT = "v0.0.3-pt-br";

/** The raw model of the pt-BR release, beside the English one (`AULA_VOICE_FILES`). */
export const AULA_VOICE_FILES_PT = {
  model: {
    name: "model.safetensors",
    bytes: 34_108_276,
    sha256: "d9be2ce00efb4af3de09cde6e4ab353481400edab7f13adac62e47ebb07f1ddf",
  },
  config: {
    name: "config.json",
    bytes: 2888,
    sha256: "6b95cb79c0949f3ab9d3e810f0f4168100fd0a9b7733b7e168419cdae68d231b",
  },
} as const satisfies Record<string, ModelFile>;

/** The release of aula-voice for Spanish: a student of Kokoro `ef_dora`, which reads the phonemes of the
 * neural Spanish G2P (`"g2p": "aula-es"` in its `config.json`). */
export const AULA_VOICE_RELEASE_ES = "v0.0.4-es-419";

/** The raw model of the Spanish release, beside the English one (`AULA_VOICE_FILES`). */
export const AULA_VOICE_FILES_ES = {
  model: {
    name: "model.safetensors",
    bytes: 34_108_276,
    sha256: "c8c9066b046ed969b021497b03f4b6d6b92d41be9bec75c152d86280e71ca900",
  },
  config: {
    name: "config.json",
    bytes: 2889,
    sha256: "54036ce2ac67eed2452c33ac8fd21b497c337f9ef964c36076449bbf934f3018",
  },
} as const satisfies Record<string, ModelFile>;
