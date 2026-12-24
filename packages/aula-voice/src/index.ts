// aula-voice: the narration glue around the engine: the narrators of the voices (the engine speaks
// a sentence of aula-voice in one call; the Phonon runtime speaks the others), the join of a cue, of a
// chapter and of a script, the speech task. `./program` has the parts that only the command uses: the
// asset cache and the download.
export {
  AULA_VOICE_FILES,
  AULA_VOICE_FILES_ES,
  AULA_VOICE_FILES_PT,
  AULA_VOICE_RELEASE,
  AULA_VOICE_RELEASE_ES,
  AULA_VOICE_RELEASE_PT,
  aulaVoiceUrl,
} from "./aula-voice.ts";
export type { ModelFile } from "./aula-voice.ts";
export { cueSentences, cueSpeech, cueTime } from "./cue.ts";
export type { CueText, PacedCue, Speech, Timing } from "./cue.ts";
export { voiceNarrator } from "./narrator.ts";
export type { Narrator, NarratorCapability, Narrators, VoiceDownload } from "./narrator.ts";
export { getReferenceMemoized } from "./speech-narrator.ts";
export { warpedSpeech } from "./warped.ts";
export { getPhononModelMemoized, phononLanguage } from "./phonon.ts";
export type { PhononCapability, PhononRuntime } from "./phonon.ts";
export { inScriptOrder, narrateScript, narratedChapter, timeChapter } from "./script.ts";
export type { NarratedChapter } from "./script.ts";
export { effectiveVoice, projectNarrator } from "./voice.ts";
export type { VoiceChoice } from "./voice.ts";
export type { PinnedFile } from "aula-engine";
