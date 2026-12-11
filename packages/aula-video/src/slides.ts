// The slides of a video (#1262): the list of its slides and the scene of a paragraph's text.
// A slide is the title card (`c0`), a chapter card (`c<n>`) or a paragraph (`c<n>p<m>`): the
// ids are the fragments of the slides page. The text scene is drawn with the engine
// (`renderScene` of `@beff/aula-core`, its glyphs shaped in Rust) with a shadow copy under
// it; the sampler of a slide paints it over the picture's last frame, in the same frame
// (`SceneSampler.slide` of `@beff/aula-core/sampler`). No program in Node draws slides: this
// module only makes the text's outlines, in the build worker of the page, one paragraph at a
// time, as the card makes a chapter's heading.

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

/** The slide of the fragment `id` (`c0`, `c<n>`, `c<n>p<m>`) in `slides`, or the title slide
 * when the fragment names no slide. */
export function slideOf(slides: readonly SlideRef[], id: string): SlideRef {
  return slides.find((slide) => slide.id === id) ?? slides[0] ?? { id: "c0", chapter: 0, paragraph: null };
}

/** `text` wrapped to lines of about `chars` characters, at spaces. */
export function wrapSlideText(text: string, chars = 52): string {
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

/** The widest and highest a slide's text may be, in scene units: the frame is about 14.2 by
 * 8, and the text sits at its bottom, clear of its edge. */
const TEXT_WIDTH = 12.4;
const TEXT_HEIGHT = 2.4;
/** The centre of a slide's text: at the bottom of the frame, clear of its edge (the frame
 * is 8 units high, so its bottom edge is at −4). */
const TEXT_AT: m.Point = [0, -2.55];
/** The shadow of the text: down and to the right, in black at this opacity. */
const SHADOW_SHIFT: m.Point = [0.035, -0.035];
const SHADOW_OPACITY = 0.6;

/** The scene of the paragraph text `text` of a slide: the words, wrapped, with a shadow
 * copy under them, at the bottom of the frame in the ink of the theme. Frame 0 is the text
 * complete; the sampler paints it over the picture. */
export function slideTextScene(text: string, theme: Theme): Uint8Array {
  const ink = theme.picture.ink;
  const body = m.Text(wrapSlideText(text), { role: "body", fontSize: 34, color: ink });
  const scale = Math.min(1, TEXT_WIDTH / Math.max(body.width, 0.01), TEXT_HEIGHT / Math.max(body.height, 0.01));
  if (scale < 1) body.scale(scale);
  body.moveTo(TEXT_AT);
  const shadow = body.copy().setFill("#000000", { opacity: SHADOW_OPACITY }).shift(SHADOW_SHIFT);
  const run = renderScene((s) => {
    s.add(shadow, body);
    s.wait(0.1);
  });
  return run.scene;
}
