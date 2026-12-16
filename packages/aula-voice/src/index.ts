// aula-voice: the narration glue around the engine: the narrators of the voices (the engine speaks
// a cue of aula-voice in one call; the Phonon runtime speaks the others), the join of a chapter and
// of a script, the voices and their pinned files, the cue task. `./node` has the parts that need
// Node: the asset cache and the download, aula-voice in Node.
export { HOSTS_ID, SITE_ASSETS, VOICE_HOST_FIELDS, assetPath, assetUrl, voiceHostOf } from "./assets.ts";
export type { AssetFile, Hosts } from "./assets.ts";
export { aulaVoiceModel, speakCue } from "./aula-voice-tts.ts";
export type { AulaVoiceModel } from "./aula-voice-tts.ts";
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
  aulaVoiceOf,
  aulaVoiceUrl,
} from "./aula-voice.ts";
export type { ModelFile, Timing } from "./aula-voice.ts";
export { narratorsOf, oneNarrator } from "./narrator.ts";
export type { Narrator, NarratorParts, Narrators, Speech, TextCue } from "./narrator.ts";
export { PHONON_HOST } from "./phonon-files.ts";
export { hasTagger, TAGGER_FILES, TAGGER_HOSTS, TAGGER_LANGUAGES } from "./tagger-files.ts";
export type { TaggerPinnedFiles } from "./tagger-files.ts";
export { phononLanguage, phononModel } from "./phonon.ts";
export type { PhononRuntime } from "./phonon.ts";
export { inScriptOrder, narrateScript, narratedChapter, spokenCue, timeChapter } from "./script.ts";
export type { NarratedChapter } from "./script.ts";
export { speechNarrator, timingOf } from "./speech-narrator.ts";
export { effectiveVoice, projectNarrator, voiceArgument } from "./voice.ts";
export type { VoiceChoice } from "./voice.ts";
export { CHUNK_WORDS, VOICES, voiceFiles, voiceKey } from "./voices.ts";
export type { PinnedFile } from "./voices.ts";
export { wav } from "./wav.ts";
