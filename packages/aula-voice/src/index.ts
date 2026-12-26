// aula-voice: the narration glue around the engine: the live narrator of each language (the engine speaks
// a sentence in one call), the word times of a voice that gives none, the join of a cue, of a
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
export { liveNarrator, nothingToSay } from "./narrator.ts";
export type { MeasuringNarrator, Narrator, NarratorCapability, Narrators, VoiceDownload } from "./narrator.ts";
export { warpedSpeech } from "./warped.ts";
export { narrateScript, narratedChapter, timeChapter } from "./script.ts";
export type { NarratedChapter } from "./script.ts";
export { projectNarrator } from "./voice.ts";
export type { PinnedFile } from "aula-engine";
