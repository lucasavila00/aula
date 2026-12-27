// All the types of aula-engine: `@beff/aula` exports them too. A new type needs no line here. When two of
// these modules have a type with the same name, the compiler reports it: the lines with names say which one has
// the name, and give the other one its own name.
export type * from "./asset.ts";
export type * from "./caption.ts";
export type * from "./diagnostics.ts";
export type * from "./errors.ts";
export type * from "./files.ts";
export type * from "./lazy.ts";
export type * from "./lexicon.ts";
export type * from "./load.ts";
export type * from "./mark.ts";
export type * from "./page-tokens.ts";
export type * from "./run-storage.ts";
export type * from "./run.ts";
export type * from "./sampler.ts";
export type * from "./saved-video.ts";
export type * from "./scene.ts";
export type * from "./site.ts";
export type * from "./tex.ts";
export type * from "./tex-mathjax.ts";
export type * from "./text.ts";
export type * from "./user-code.ts";
export type * from "./generated/check.ts";
export type * from "./generated/component-types.ts";
export type { ChapterText, ParagraphText, SayPart } from "./generated/component-types.ts";
export type * from "./generated/narration.ts";
export type {
  ChapterText as ScriptChapterText,
  ParagraphText as ScriptParagraphText,
  SayPart as ScriptSayPart,
} from "./generated/narration.ts";
export type * from "./generated/sampler-exports.ts";
export type * from "./generated/site.ts";
export type { NarrationLanguage } from "./generated/site.ts";
