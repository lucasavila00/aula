// aula-voice: the narration pipeline around one model call: phonemes, batches, alignment, the
// join of a chapter and of a script, the voices and their pinned files, the cue task. `./node` has
// the parts that need Node: the asset cache and the download, aula-voice in Node.
export { HOSTS_ID, SITE_ASSETS, VOICE_HOST_FIELDS, assetPath, assetUrl, voiceHostOf } from "./assets.ts";
export type { AssetFile, Hosts } from "./assets.ts";
export { aulaVoiceModel } from "./aula-voice-tts.ts";
export {
  AULA_VOICE_FILES,
  AULA_VOICE_FILES_ES,
  AULA_VOICE_FILES_PT,
  AULA_VOICE_HOST,
  AULA_VOICE_HOST_ES,
  AULA_VOICE_HOST_PT,
  AULA_VOICE_RELEASE,
  AULA_VOICE_RELEASE_ES,
  AULA_VOICE_RELEASE_PT,
  AULA_VOICE_WEIGHTS,
  AULA_VOICE_WEIGHTS_ES,
  AULA_VOICE_WEIGHTS_PT,
  AULA_VOICE_WEIGHT_FILES,
  LANGUAGE_PIPES,
  MAX_TOKENS,
  aulaVoiceOf,
  aulaVoiceUrl,
  predictAulaVoice,
  speakAulaVoice,
} from "./aula-voice.ts";
export type { AulaVoiceModel, AulaVoiceParts, ModelFile, Timing } from "./aula-voice.ts";
export { studentWeightFile } from "./avw.ts";
export { narratorsOf, oneNarrator, phonemize } from "./narrator.ts";
export type { Narrator, NarratorParts, Narrators, TextCue } from "./narrator.ts";
export { soundSpan } from "./pace.ts";
export { britishPhonemizer, portuguesePhonemizer, spanishPhonemizer } from "./phonemize.ts";
export { PHONON_HOST } from "./phonon-files.ts";
export { phononLanguage, phononModel } from "./phonon.ts";
export type { PhononRuntime } from "./phonon.ts";
export { processRunStorage, runStorageCapabilities } from "./run-storage.ts";
export type { RunStorageCapability } from "./run-storage.ts";
export {
  cueSamples,
  inScriptOrder,
  joinChapter,
  narrateScript,
  placeCues,
  scriptAudio,
  timeChapter,
  withWaits,
} from "./script.ts";
export type { CuePlace, NarratedChapter } from "./script.ts";
export { speechNarrator, timingOf } from "./speech-narrator.ts";
export { captionTexts, delayNarration, iso639Code, srtText, subtitlesOf } from "./srt.ts";
export type { CaptionText, Subtitle } from "./srt.ts";
export { batchesOf, tokenize } from "./tokens.ts";
export type { Speech, TokenBatch } from "./tokens.ts";
export { KOKORO_PHONEMES, KOKORO_VOCAB, TOKEN_TABLE } from "./vocab.ts";
export { effectiveVoice, projectNarrator, voiceArgument } from "./voice.ts";
export type { VoiceChoice } from "./voice.ts";
export { CHUNK_WORDS, VOICES, voiceFiles, voiceKey } from "./voices.ts";
export type { PinnedFile } from "./voices.ts";
export { wav } from "./wav.ts";
