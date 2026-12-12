// The rules of the aula method for `aula check` (#1392): the base theme of the method
// (`method()` of `../base.ts`) gives them as its `ruleSet`. RULES.md tags each rule that a
// program checks with its code. A kit keeps the rules it wants, changes the options of one
// (`{ ...slowMove, options: { factor: 4 } }`) or adds its own, written on the same API (`Rule`
// of `@beff/aula`); a theme part that gives `ruleSet` adds its rules to the parts before it.

import type { RuleSet } from "@beff/aula";

import { fastChapter, heldPictureSpeech, longParagraph, narrationWaits, slowMove } from "./clock.ts";
import {
  captionOverlap,
  layoutArrow,
  layoutBrief,
  layoutContrast,
  layoutFrame,
  layoutGlyph,
  layoutOverlap,
  layoutShape,
  layoutTiny,
  noticeOverlap,
  pictureTooLarge,
  sharedObjectPlay,
} from "./layout.ts";
import { methodMissingSource, methodNoMechanism } from "./method.ts";
import { musicSameBed, musicSameSeed } from "./series.ts";
import { embedNoSentence, heldPictureSays, noMetaphor, paragraphNoMove, sparsePictures } from "./story.ts";

export {
  captionOverlap,
  embedNoSentence,
  fastChapter,
  heldPictureSays,
  heldPictureSpeech,
  layoutArrow,
  layoutBrief,
  layoutContrast,
  layoutFrame,
  layoutGlyph,
  layoutOverlap,
  layoutShape,
  layoutTiny,
  longParagraph,
  methodMissingSource,
  methodNoMechanism,
  musicSameBed,
  musicSameSeed,
  narrationWaits,
  noMetaphor,
  noticeOverlap,
  paragraphNoMove,
  pictureTooLarge,
  sharedObjectPlay,
  slowMove,
  sparsePictures,
};

/** Every rule of the method, in the order of its findings in a play, a paragraph and a move. */
export const rules: RuleSet = [
  sharedObjectPlay,
  layoutBrief,
  layoutTiny,
  layoutGlyph,
  layoutFrame,
  noticeOverlap,
  captionOverlap,
  pictureTooLarge,
  layoutArrow,
  layoutOverlap,
  layoutShape,
  layoutContrast,
  embedNoSentence,
  paragraphNoMove,
  heldPictureSays,
  methodNoMechanism,
  methodMissingSource,
  noMetaphor,
  sparsePictures,
  slowMove,
  narrationWaits,
  longParagraph,
  heldPictureSpeech,
  fastChapter,
  musicSameSeed,
  musicSameBed,
];
