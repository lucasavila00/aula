// The slides of a video: the list of its slides and the scene of a paragraph's text.
// A slide is the title card (`c0`), a chapter card (`c<n>`) or a paragraph (`c<n>p<m>`): the
// ids are the fragments of the slides page. The text scene is drawn with the engine
// (`renderScene` of `aula-engine`, its glyphs shaped in Rust), with no shadow; the sampler
// of a slide paints it in the bottom band of the picture's last frame, scaled into the top
// part, in the same frame (`SceneSampler.slide` of `aula-engine`). No
// program in Node draws slides: this module only makes the text's outlines, in the build
// worker of the page, one paragraph at a time, as the card makes a chapter's heading. All
// the paragraph slides of one video share one text size and line break (`slideLayout` of the
// engine), computed once from all its paragraphs, so the size does not jump from slide to slide.

import { m, renderScene, type Theme } from "@beff/aula";

/** One slide of a video: its fragment id, its timeline chapter (0 is the title card), and
 * its paragraph in the chapter (null: the title or chapter card). */
export interface SlideRef {
  id: string;
  chapter: number;
  paragraph: number | null | undefined;
}

/** The slides of a video, in order: the title slide, then for each chapter its card slide
 * and one slide for each paragraph. `paragraphs` counts the paragraphs of each timeline
 * chapter (the title card first, with none). */
export function slideRefs(paragraphs: readonly number[]): SlideRef[] {
  const slides: SlideRef[] = [{ id: "c0", chapter: 0, paragraph: null }];
  paragraphs.forEach((count, chapter) => {
    if (chapter === 0) return;
    slides.push({ id: `c${String(chapter)}`, chapter, paragraph: null });
    for (let p = 0; p < count; p++) {
      slides.push({ id: `c${String(chapter)}p${String(p + 1)}`, chapter, paragraph: p });
    }
  });
  return slides;
}

/** The time of a move between two paragraph slides, in seconds (#1350): the move ends, and the
 * target slide settles, this long after the click. */
export const SLIDE_MOVE_SECONDS = 8;

/** The time constant of the move's curve, in seconds: the value at which the move is at 90 %
 * of its distance 0.6 s after the click (#1350). */
const SLIDE_MOVE_TAU = 0.0727;

/** The share of the distance of a move between two slides that is done `seconds` after the
 * click (#1350): `p(t) = (1 − (1 + t/τ)^−1) / (1 − (1 + T/τ)^−1) = t (τ + T) / (T (τ + t))`,
 * with `T` = `SLIDE_MOVE_SECONDS`. It is fast at the start (90 % at 0.6 s), turns with a round
 * knee, and has a long, soft tail that uses all of the 8 s: no corner and no jerk. 0 before
 * the click, 1 from `T` on. */
export function slideMoveShare(seconds: number): number {
  if (seconds <= 0) return 0;
  if (seconds >= SLIDE_MOVE_SECONDS) return 1;
  return (seconds * (SLIDE_MOVE_TAU + SLIDE_MOVE_SECONDS)) / (SLIDE_MOVE_SECONDS * (SLIDE_MOVE_TAU + seconds));
}

/** The timeline frame of a move from frame `from` to frame `to`, `seconds` after the click
 * (#1350): the frame at the share `slideMoveShare(seconds)` of the way, rounded. */
export function slideMoveFrame(from: number, to: number, seconds: number): number {
  return Math.round(from + (to - from) * slideMoveShare(seconds));
}

/** The slide of the fragment `id` (`c0`, `c<n>`, `c<n>p<m>`) in `slides`, or the title slide
 * when the fragment names no slide. */
export function slideOf(slides: readonly SlideRef[], id: string): SlideRef {
  return slides.find((slide) => slide.id === id) ?? slides[0] ?? { id: "c0", chapter: 0, paragraph: null };
}

/** The scene of the paragraph text of a slide: its `lines` at `fontSize`, the one size of the
 * paragraph slides of its video (`slideLayout` of the engine), centred in the frame, in the
 * ink of the theme, with no shadow. Frame 0 is the text complete; the sampler moves its centre
 * into the band (the bottom third of the frame) and scales the picture into the part above it,
 * so the two never overlap. The size already fits the band's inner box, so no slide scales its
 * text alone. */
export function slideTextScene(lines: readonly string[], theme: Theme, fontSize: number): Uint8Array {
  const body = m.Text(lines.join("\n"), { role: "body", fontSize, color: theme.picture.ink });
  const run = renderScene((s) => {
    s.add(body);
    s.wait(0.1);
  }, {});
  return run.scene;
}
