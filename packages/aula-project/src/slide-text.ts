// The texts of the slides of a chapter: one scene, whose frames show one paragraph after the other. The
// engine shapes the glyphs (`renderScene` of `@beff/aula`), with no shadow. The sampler paints a frame of it in the
// bottom band of a slide (`SceneSampler.slide` of `aula-engine`). All the paragraphs of a video have one text size and
// one line width (`slideLayout` of the engine), so the size does not jump from slide to slide.

import { type Theme, m, renderScene } from "@beff/aula";
import type { SceneFile } from "aula-engine";

/** The frames of the scene that show one paragraph. */
const FRAMES = 6;

/** The frame of the scene of the texts that shows paragraph `paragraph` of its chapter. */
export const slideTextFrame = (paragraph: number): number => paragraph * FRAMES;

/** The scene of the texts of a chapter: the lines of each paragraph of `paragraphs` at `fontSize`, centred in the
 * frame, in the ink of the theme, with no shadow. The sampler moves the centre into the band (the bottom third of the
 * frame) and scales the picture into the part above it, so the two never overlap. The size already fits the
 * band's inner box, so no slide scales its text alone. */
export function slideTextScene(paragraphs: readonly (readonly string[])[], theme: Theme, fontSize: number): SceneFile {
  const run = renderScene((s) => {
    for (const lines of paragraphs) {
      const body = m.Text(lines.join("\n"), { role: "body", fontSize, color: theme.picture.ink });
      s.add(body);
      s.wait(FRAMES / 60);
      s.remove(body);
    }
  }, {});
  return run.scene;
}
