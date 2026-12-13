// The narration pipeline of aula: text to phonemes, batching, pauses, word times and the
// narration of a script, around one model call: aula-voice's.

export * from "./align.ts";
export * from "./assets.ts";
export * from "./aula-voice.ts";
export * from "./avw.ts";
export * from "./hosted.ts";
export * from "./run-storage.ts";
export * from "./phonemize.ts";
export * from "./script.ts";
export * from "./srt.ts";
export * from "./tokens.ts";
export * from "./vocab.ts";
export * from "./wav.ts";
export * from "./music.ts";
export * from "./voices.ts";
export { PHONON_HOST } from "./phonon-files.ts";
export {
  narratorsOf,
  type Narrator,
  type NarratorParts,
  type Narrators,
  type TextCue,
  oneNarrator,
  type VoiceDownload,
} from "./narrator.ts";
export type { SentencePace } from "./pace.ts";
export { speechNarrator, timingOf } from "./speech-narrator.ts";
export type { MixSound } from "@beff/aula-core/run";
export type { ScriptCue } from "@beff/aula-core/text";
