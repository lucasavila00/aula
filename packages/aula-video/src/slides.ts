// The slides of a video (#1262): the list of its slides and the scene of a paragraph's text.
// A slide is the title card (`c0`), a chapter card (`c<n>`) or a paragraph (`c<n>p<m>`): the
// ids are the fragments of the slides page. The text scene is drawn with the engine
// (`renderScene` of `@beff/aula-core`, its glyphs shaped in Rust), with no shadow; the sampler
// of a slide paints it in the bottom band of the picture's last frame, scaled into the top
// part, in the same frame (`SceneSampler.slide` of `@beff/aula-core/sampler`, #1311). No
// program in Node draws slides: this module only makes the text's outlines, in the build
// worker of the page, one paragraph at a time, as the card makes a chapter's heading.

import { m, renderScene, type Theme } from "@beff/aula-core";

/** One slide of a video: its fragment id, its timeline chapter (0 is the title card), and
 * its paragraph in the chapter (null: the title or chapter card). */
export interface SlideRef {
  id: string;
  chapter: number;
  paragraph: number | null;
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

/** `text` wrapped to lines of about `chars` characters, at spaces. The default fits the
 * band's inner width at the text's font size (#1311): the longest paragraphs of the real
 * videos (354 characters) then take five lines. */
export function wrapSlideText(text: string, chars = 72): string {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line === "") line = word;
    else if (line.length + 1 + word.length <= chars) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line !== "") lines.push(line);
  return lines.join("\n");
}

/** The widest and highest a slide's text may be, in scene units: the inner box of the
 * bottom band (#1311). The frame is 14.22 by 8 units and the band is its bottom third
 * (`SLIDE_BAND_SHARE` of the Rust sampler), so the band is 2.67 units high; the text fits
 * inside it with about 0.23 units to spare above and below, and 0.71 units at each side.
 * At 1280×720 (90 pixels a unit) the longest real paragraph (354 characters, five lines at
 * the wrap above) fits this box scaled to about 0.85 of the font size below — an effective
 * size of about 24, still readable — instead of shrinking to half, as the old box did. */
const TEXT_WIDTH = 12.8;
const TEXT_HEIGHT = 2.2;

/** The scene of the paragraph text `text` of a slide: the words, wrapped, centred in the
 * frame and sized to the band's inner box, in the ink of the theme, with no shadow. Frame 0
 * is the text complete; the sampler moves its centre into the band (the bottom third of the
 * frame) and scales the picture into the part above it, so the two never overlap. */
export function slideTextScene(text: string, theme: Theme): Uint8Array {
  const ink = theme.picture.ink;
  const body = m.Text(wrapSlideText(text), { role: "body", fontSize: 28, color: ink });
  const scale = Math.min(1, TEXT_WIDTH / Math.max(body.width, 0.01), TEXT_HEIGHT / Math.max(body.height, 0.01));
  if (scale < 1) body.scale(scale);
  const run = renderScene((s) => {
    s.add(body);
    s.wait(0.1);
  });
  return run.scene;
}
