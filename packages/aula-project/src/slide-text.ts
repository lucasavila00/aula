// The texts of the slides of a video: one scene for each chapter, which shows one paragraph after the other. The
// engine shapes the glyphs (`renderScene` of `@beff/aula`), with no shadow. The sampler paints the picture of one paragraph in the
// bottom band of a slide (`SceneSampler.slide` of `aula-engine`). All the paragraphs of a video have one text size and
// one line width (`slideLayout` of the engine), so the size does not jump from slide to slide.

import { type LazyVideo, m, renderScene, type Theme, withProjectFonts } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import { getEngine, type Host, type RunStorageCapability, type SceneFile } from "aula-engine";

/** The scene of the texts of a chapter: the lines of each paragraph of `paragraphs` at `fontSize`, each for `seconds`, centred
 * in the frame, in the ink of the theme, with no shadow. The sampler moves the centre into the band (the bottom third of the
 * frame) and scales the picture into the part above it, so the two never overlap. The size already fits the
 * band's inner box, so no slide scales its text alone. */
export function slideTextScene(
  paragraphs: readonly (readonly string[])[],
  theme: Theme,
  fontSize: number,
  seconds: number,
): SceneFile {
  const draw = (s: m.Scene): void => {
    for (const lines of paragraphs) {
      const body = m.Text(lines.join("\n"), { role: "body", fontSize, color: theme.picture.ink });
      s.add(body);
      s.wait(seconds);
      s.remove(body);
    }
  };
  return renderScene(draw, theme.picture.background, {}).scene;
}

/** The scene of the texts of each chapter of `video` that has a paragraph. `chapters` has the text of each paragraph of each
 * chapter. A scene shows each paragraph for `seconds`. */
export function slideTextScenes(
  capabilities: Capabilities<RunStorageCapability>,
  video: Pick<LazyVideo, "theme" | "place" | "language">,
  chapters: readonly (readonly string[])[],
  seconds: number,
  host: Host,
): SceneFile[] {
  return withProjectFonts(video, host, () => {
    const { engine } = getEngine(capabilities);
    const { size, lines } = engine.slideLayout(chapters.flat(), { role: "body", slant: "upright" });
    let at = 0;
    return chapters.flatMap((own) => {
      const from = at;
      at += own.length;
      return own.length === 0 ? [] : [slideTextScene(lines.slice(from, at), video.theme, size, seconds)];
    });
  });
}
