// aula-voice: the narration glue around the engine: what a narrator is, the word times of a voice that gives none, the
// join of a cue, of a chapter and of a script, the speech task.
export { AULA_VOICE_RELEASE } from "./aula-voice.ts";
export { cueSentences, cueSpeech } from "./cue.ts";
export type { CueText, PacedCue, Speech, Timing } from "./cue.ts";
export type { Narrator, NarratorCapability, Narrators, VideoScript } from "./narrator.ts";
export { warpedSpeech } from "./warped.ts";
export { narrateScript, narratedChapter, spokenDrawing, timeChapter } from "./script.ts";
export type { NarratedChapter } from "./script.ts";
export { projectNarrator, projectScript } from "./voice.ts";
export type { PinnedFile } from "aula-engine";
