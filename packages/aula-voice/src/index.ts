// aula-voice: the narration glue around the engine: what a narrator is, the word times of a voice that gives none, the
// join of a cue, of a chapter and of a script, the speech task. `./program` has the parts that only the command uses: the
// asset cache and the download.
export { AULA_VOICE_RELEASE } from "./aula-voice.ts";
export { cueSentences, cueSpeech, cueTime } from "./cue.ts";
export type { CueText, PacedCue, Speech, Timing } from "./cue.ts";
export { nothingToSay } from "./narrator.ts";
export type { MeasuringNarrator, Narrator, NarratorCapability, Narrators, VoiceDownload } from "./narrator.ts";
export { warpedSpeech } from "./warped.ts";
export { narrateScript, narratedChapter, timeChapter } from "./script.ts";
export type { NarratedChapter } from "./script.ts";
export { projectNarrator } from "./voice.ts";
export type { PinnedFile } from "aula-engine";
