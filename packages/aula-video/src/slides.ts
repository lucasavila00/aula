// The slides of a video (#1262): the list of its slides and the scene of a paragraph's text.
// A slide is the title card (`c0`), a chapter card (`c<n>`) or a paragraph (`c<n>p<m>`): the
// ids are the fragments of the slides page. The text scene is drawn with the engine
// (`renderScene` of `@beff/aula-core`, its glyphs shaped in Rust), with no shadow; the sampler
// of a slide paints it in the bottom band of the picture's last frame, scaled into the top
// part, in the same frame (`SceneSampler.slide` of `@beff/aula-core/sampler`, #1311). No
// program in Node draws slides: this module only makes the text's outlines, in the build
// worker of the page, one paragraph at a time, as the card makes a chapter's heading. All
// the paragraph slides of one video share one text size and wrap (#1349, `slideTextFontSize`),
// computed once from all its paragraphs, so the size does not jump from slide to slide.

import { m, renderScene, type Theme } from "@beff/aula-core";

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

/** The widest and highest a slide's text may be, in scene units (#1349): the inner box of the
 * bottom band (#1311). The frame is 14.22 by 8 units and the band is its bottom third
 * (`SLIDE_BAND_SHARE` of the Rust sampler), so the band is 2.67 units high; the text fits
 * inside it with about 0.23 units to spare above and below, in the same way `TEXT_HEIGHT`
 * bounded it before. The width is narrower than the band's old inner width of 12.8: the text
 * rides the chapter camera at `TEXT_DEPTH = 3.0` (#1312, `crates/aula-scene/src/sample.rs`),
 * so a push-in grows it by up to 12 % (three times the camera's 4 %). At 10.8 units a full
 * line is then 10.8 × 1.12 = 12.1 units wide, keeping at least 1 unit (90 pixels at
 * 1280×720) at each side of the 14.22-unit frame even at that most, where 12.8 grew past the
 * frame. At rest a full line leaves about 1.7 units at each side. */
const TEXT_WIDTH = 10.8;
const TEXT_HEIGHT = 2.2;

/** The largest size of a slide's text (#1349): no paragraph slide of a video is set larger
 * than this, however short it is. */
export const SLIDE_TEXT_MAX_FONT_SIZE = 28;

/** The wrap calibration of #1311: 72 characters at fontSize 28 filled the band's then inner
 * width of 12.8 units. A character is wider in proportion to the font size, so the count
 * that fills a width goes down in proportion to the size and up in proportion to the width:
 * at the largest size and the width above it is ⌊72 × 10.8 / 12.8⌋ = 60 characters. */
const WRAP_REFERENCE_CHARS = 72;
const WRAP_REFERENCE_WIDTH = 12.8;

/** The number of characters that fills [`TEXT_WIDTH`] at `fontSize`, by the calibration
 * above (#1349). Measuring the words (`slideTextFontSize`) then guarantees the box, because
 * a line of wide letters is wider than the average character the count assumes. */
export function slideWrapChars(fontSize: number): number {
  return Math.max(
    1,
    Math.floor(WRAP_REFERENCE_CHARS * (TEXT_WIDTH / WRAP_REFERENCE_WIDTH) * (SLIDE_TEXT_MAX_FONT_SIZE / fontSize)),
  );
}

/** `text` wrapped to lines of about `chars` characters, at spaces. The default is the wrap
 * at the largest size (`slideWrapChars(28)`, 60 characters, #1349): a caller that passes the
 * video's size passes its wrap too (`slideTextFontSize`). */
export function wrapSlideText(text: string, chars = slideWrapChars(SLIDE_TEXT_MAX_FONT_SIZE)): string {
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

/** The one size and wrap of all the paragraph slides of a video (#1349): the largest size,
 * at most [`SLIDE_TEXT_MAX_FONT_SIZE`], at which every paragraph fits the box above at the
 * wrap of that size (`slideWrapChars`), measured in the fonts of the theme. The height
 * decides the size found this way (it grows with the size, the wrap giving fewer lines as
 * the size falls). A line of wide letters can still be wider than the average character
 * the wrap count assumes, so at the wrap found, the measured widest and tallest paragraph
 * scale the size once for the whole video (width and height both grow in proportion to the
 * size at a fixed wrap) — the fit each slide once made alone, now made once for the video.
 * Every paragraph slide then uses this size: a short paragraph is shorter text, not larger
 * text. The build computes it from all the paragraphs of the video before its text scenes
 * (the font context of the video must be the caller's, as for `slideTextScene`). */
export function slideTextFontSize(paragraphs: readonly string[], theme: Theme): { fontSize: number; chars: number } {
  const ink = theme.picture.ink;
  const widestTallest = (fontSize: number, chars: number): { width: number; height: number } => {
    let width = 0;
    let height = 0;
    for (const paragraph of paragraphs) {
      const body = m.Text(wrapSlideText(paragraph, chars), { role: "body", fontSize, color: ink });
      width = Math.max(width, body.width);
      height = Math.max(height, body.height);
    }
    return { width, height };
  };
  let size = SLIDE_TEXT_MAX_FONT_SIZE;
  let box = widestTallest(size, slideWrapChars(size));
  while (size > 1 && box.height > TEXT_HEIGHT) {
    size -= 1;
    box = widestTallest(size, slideWrapChars(size));
  }
  const scale = Math.min(1, TEXT_WIDTH / Math.max(box.width, 0.01), TEXT_HEIGHT / Math.max(box.height, 0.01));
  return { fontSize: size * scale, chars: slideWrapChars(size) };
}

/** The scene of the paragraph text `text` of a slide, at the one size and wrap of its video
 * (`slideTextFontSize`, #1349; `chars` defaults to the wrap of `fontSize`): the words,
 * wrapped, centred in the frame, in the ink of the theme, with no shadow. Frame 0 is the
 * text complete; the sampler moves its centre into the band (the bottom third of the frame)
 * and scales the picture into the part above it, so the two never overlap. The size already
 * fits the band's inner box, so no slide scales its text alone. */
export function slideTextScene(
  text: string,
  theme: Theme,
  fontSize: number,
  chars: number = slideWrapChars(fontSize),
): Uint8Array {
  const ink = theme.picture.ink;
  const body = m.Text(wrapSlideText(text, chars), { role: "body", fontSize, color: ink });
  const run = renderScene((s) => {
    s.add(body);
    s.wait(0.1);
  });
  return run.scene;
}
