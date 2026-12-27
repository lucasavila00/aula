/** The aula method in code: ``paragraph`mechanism`({ sources })``, the paragraph item of the
 * method, `method`, the theme part of the rules of the method, and each rule of the method for
 * `aula check` (RULES.md tags each rule that a program checks with its code). A repository gives
 * `export default method` in its `theme.ts`. */
import { paragraph as coreParagraph, type ParagraphOptions, tagText, type TimelineItem } from "@beff/aula";
export {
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
} from "./rules/layout.ts";
export { unlitText } from "./rules/light.ts";
export { fastChapter, heavyObject, heldPictureSpeech, longParagraph, narrationWaits, slowMove } from "./rules/clock.ts";
export { methodMissingSource, methodNoMechanism } from "./rules/method.ts";
export {
  fileNames,
  type FileNamesOptions,
  type NameStyle,
  repositoryImport,
  repositoryLayout,
} from "./rules/repository.ts";
export { musicSameBed, musicSameSeed } from "./rules/playlist.ts";
export { embedNoSentence, heldPictureSays, noMetaphor, paragraphNoMove, sparsePictures } from "./rules/story.ts";
export { method } from "./base.ts";

/** The notes of one paragraph. */
export interface ParagraphNotes {
  /** The sources that support it. A source with no space and no `://`, and with a `/` or a
   * `.`, is a path from the repository, and it must be a file
   * (`method-missing-source`). */
  sources: readonly string[];
  /** What the viewer must understand, in one sentence (`method-no-mechanism`). */
  mechanism: string;
}

/** The seconds that each move of a paragraph of the method starts before the first word of
 * its `say`: the picture leads the sound by about 6 frames, as a film editor cuts it (a
 * J-cut). The change then feels like the cause of the word, not a reply to it. */
const LEAD = 0.1;

/** What the call of a paragraph gives: its sources, and its own pause when it is not that of the
 * theme. */
export type ParagraphFields = Omit<ParagraphNotes, "mechanism"> & Pick<ParagraphOptions, "paragraphPauseSeconds">;

/** ``paragraph`mechanism`({ sources, paragraphPauseSeconds? })``: a paragraph with its notes, a
 * core paragraph item. The text of the tag is the mechanism: one line, with no `${…}`.
 * `aula timeline` prints the notes, and the rules of the method (`rules`) check them. Each move of
 * the paragraph starts 0.1 seconds before the first word of its `say`. */
export function paragraph(strings: TemplateStringsArray): (fields: ParagraphFields) => TimelineItem {
  const mechanism = tagText("paragraph", strings);
  return ({ sources, paragraphPauseSeconds }) =>
    coreParagraph({ mechanism, sources }, { lead: LEAD, paragraphPauseSeconds });
}
