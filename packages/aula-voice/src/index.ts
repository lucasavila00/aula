// aula-voice: the narration glue around the engine: the narrators of the voices (the engine speaks
// a cue of aula-voice in one call; the Phonon runtime speaks the others), the join of a chapter and
// of a script, the cue task. `./node` has the parts that need
// Node: the asset cache and the download, aula-voice in Node.
export { aulaVoiceModel, speakCue } from "./aula-voice-tts.ts";
export type { AulaVoiceModel } from "./aula-voice-tts.ts";
export {
  AULA_VOICE_FILES,
  AULA_VOICE_FILES_ES,
  AULA_VOICE_FILES_PT,
  AULA_VOICE_RELEASE,
  AULA_VOICE_RELEASE_ES,
  AULA_VOICE_RELEASE_PT,
  aulaVoiceUrl,
} from "./aula-voice.ts";
export type { SpeechTiming, ModelFile, Timing } from "./aula-voice.ts";
export { finishedSpeech, playerNarrator, getCueBuildMemoized } from "./cloud.ts";
export type { CloudCues, CloudCuesCapability } from "./cloud.ts";
export { cueKeyOf, voiceNarrator } from "./narrator.ts";
export { warpedSpeech } from "./warped.ts";
export type { Narrator, NarratorCapability, Narrators, Speech, TextCue, VoiceDownload } from "./narrator.ts";
export { getPhononModelMemoized, phononLanguage } from "./phonon.ts";
export type { PhononCapability, PhononRuntime } from "./phonon.ts";
export { inScriptOrder, narrateScript, narratedChapter, spokenCue, timeChapter } from "./script.ts";
export type { NarratedChapter } from "./script.ts";
export { speechNarrator, timingOf } from "./speech-narrator.ts";
export { effectiveVoice, projectNarrator } from "./voice.ts";
export type { VoiceChoice } from "./voice.ts";
export type { PinnedFile } from "aula-engine";
