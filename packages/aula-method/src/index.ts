/** The aula method in code: ``paragraph`mechanism`({ sources })``, the paragraph item of the
 * method, `method(config?)`, the theme of the method, and `rules`, the rules of the method
 * for `aula check` (RULES.md tags each rule that a program checks with its code). A root gives
 * it as `export default method()` in its `theme.ts` (#1433); the core never imports this package. */
import { paragraph as coreParagraph, tagText, type TimelineItem } from "@beff/aula";

export { rules } from "./rules/index.ts";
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
export { fastChapter, heldPictureSpeech, longParagraph, narrationWaits, slowMove } from "./rules/clock.ts";
export { methodMissingSource, methodNoMechanism } from "./rules/method.ts";
export { musicSameBed, musicSameSeed } from "./rules/series.ts";
export { embedNoSentence, heldPictureSays, noMetaphor, paragraphNoMove, sparsePictures } from "./rules/story.ts";
export { method, type MethodConfig, type MethodRuleId, type MethodRuleSetting, type MethodSeverity } from "./base.ts";

/** The notes of one paragraph. */
export interface ParagraphNotes {
  /** The sources that support it. A source with no space and no `://`, and with a `/` or a
   * `.`, is a path from the working directory, and it must be a file
   * (`method-missing-source`). */
  sources: readonly string[];
  /** What the viewer must understand, in one sentence (`method-no-mechanism`). */
  mechanism: string;
}

/** The seconds that each move of a paragraph of the method starts before the first word of
 * its `say`: the picture leads the sound by about 6 frames, as a film editor cuts it (a
 * J-cut). The change then feels like the cause of the word, not a reply to it. */
const LEAD = 0.1;

/** ``paragraph`mechanism`({ sources })``: a paragraph with its notes, a core paragraph
 * item. The text of the tag is the mechanism: one line, with no `${…}`. `aula timeline` prints the
 * notes, and the rules of the method (`rules`) check them. Each move of the paragraph starts
 * 0.1 seconds before the first word of its `say`. */
export function paragraph(strings: TemplateStringsArray): (notes: Omit<ParagraphNotes, "mechanism">) => TimelineItem {
  const mechanism = tagText("paragraph", strings);
  return ({ sources }) => coreParagraph({ mechanism, sources }, { lead: LEAD });
}
