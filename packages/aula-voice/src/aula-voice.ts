// The aula-voice narrator (https://github.com/lucasavila00/aula-voice): the British voice
// UK_George of Ming-3.0-tts, distilled into a small model (about 9.9M parameters, v0.0.9-george,
// head convnext-src) that gives a duration for each token, with one model for each narration
// language. The host runs the model, one call for each sentence, and the engine does the rest: the G2P of the
// language, the token ids, and the word times from the frames of the tokens. The weight file of each aula voice is
// pinned in the registry of the engine (`Voice.files` of the catalog), and the raw model of each release in the test of
// these files (crates/aula-site/tests/voice_releases.rs).

/** The release of aula-voice of the English voice (its model card is MODEL_CARD.md there). */
export const AULA_VOICE_RELEASE = "v0.0.9-george";
