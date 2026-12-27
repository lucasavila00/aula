// The rules of the aula method for `aula check` (#1392): the theme part `method` of `../base.ts`
// gives them as its `rules`. RULES.md tags each rule that a program checks with its code. A kit
// keeps the rules it wants, changes the options of one
// (`{ ...slowMove, options: { factor: 4 } }`) or adds its own, written on the same API (`Rule`
// of `@beff/aula`); a theme part that gives `rules` adds its rules and settings to the parts
// before it.

import type { Rule } from "@beff/aula";

import { fastChapter, heavyObject, heldPictureSpeech, longParagraph, narrationWaits, slowMove } from "./clock.ts";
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
import { fileNames, repositoryImport, repositoryLayout } from "./repository.ts";
import { unlitText } from "./light.ts";
import { musicSameBed, musicSameSeed } from "./playlist.ts";
import { embedNoSentence, heldPictureSays, noMetaphor, paragraphNoMove, sparsePictures } from "./story.ts";

/** Every rule of the method by id, in the order of its findings in a play, a paragraph and a
 * move. */
export const rules = {
  "shared-object-play": sharedObjectPlay,
  "layout-brief": layoutBrief,
  "layout-tiny": layoutTiny,
  "layout-glyph": layoutGlyph,
  "layout-frame": layoutFrame,
  "notice-overlap": noticeOverlap,
  "caption-overlap": captionOverlap,
  "picture-too-large": pictureTooLarge,
  "layout-arrow": layoutArrow,
  "layout-overlap": layoutOverlap,
  "layout-shape": layoutShape,
  "layout-contrast": layoutContrast,
  "unlit-text": unlitText,
  "embed-no-sentence": embedNoSentence,
  "paragraph-no-move": paragraphNoMove,
  "held-picture-says": heldPictureSays,
  "method-no-mechanism": methodNoMechanism,
  "method-missing-source": methodMissingSource,
  "no-metaphor": noMetaphor,
  "sparse-pictures": sparsePictures,
  "slow-move": slowMove,
  "narration-waits": narrationWaits,
  "long-paragraph": longParagraph,
  "held-picture-speech": heldPictureSpeech,
  "fast-chapter": fastChapter,
  "heavy-object": heavyObject,
  "music-same-seed": musicSameSeed,
  "music-same-bed": musicSameBed,
  "file-names": fileNames,
  "repository-layout": repositoryLayout,
  "repository-import": repositoryImport,
} satisfies Record<string, Rule>;
