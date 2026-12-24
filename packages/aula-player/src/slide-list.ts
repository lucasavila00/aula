// The list of the slides of a video, and the move between two of them. A slide is the title card (`c0`), a chapter card
// (`c<n>`) or a paragraph (`c<n>p<m>`).

/** One slide of a video: its id, its timeline chapter (0 is the title card), and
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
