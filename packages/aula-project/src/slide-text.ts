// The texts of the slides of a video: one scene for each chapter, which shows one paragraph after the other. The
// engine shapes the glyphs (`renderScene` of `@beff/aula`), with no shadow. The sampler paints the picture of one paragraph in the
// bottom band of a slide (`SceneSampler.slide` of `aula-engine`). All the paragraphs of a video have one text size and
// one line width (`slideLayout` of the engine), so the size does not jump from slide to slide.

import { type LazyVideo, m } from "@beff/aula";
import { renderScene, withProjectFonts } from "@beff/aula/commands";
import type { Capabilities } from "@beff/diy";
import { getEngine, type Host, type RunStorageCapability, type SceneFile, type SlideTextsStep } from "aula-engine";

/** What the texts of the slides take from a video: its fonts and its colours. */
type TextVideo = Pick<LazyVideo, "theme" | "place" | "language">;

/** The scene of the texts of a chapter of `video`: the lines of each paragraph of `paragraphs` at `fontSize`, each for `seconds`, centred
 * in the frame, in the ink of the theme, with no shadow. The sampler moves the centre into the band (the bottom third of the
 * frame) and scales the picture into the part above it, so the two never overlap. The size already fits the
 * band's inner box, so no slide scales its text alone. */
function slideTextScene(
  paragraphs: readonly (readonly string[])[],
  video: TextVideo,
  fontSize: number,
  seconds: number,
  host: Host,
): SceneFile {
  const draw = (s: m.Scene): void => {
    for (const lines of paragraphs) {
      const body = m.Text(lines.join("\n"), { role: "body", fontSize, color: video.theme.picture.ink });
      s.add(body);
      s.wait(seconds);
      s.remove(body);
    }
  };
  return renderScene(draw, video.theme.picture.background, { project: video, host }).scene;
}

/** The scene of the texts of each chapter of `video` that has a paragraph. `chapters` has the paragraphs of each
 * chapter. A scene shows each paragraph for `seconds`. */
export function slideTextScenes(
  capabilities: Capabilities<RunStorageCapability>,
  video: TextVideo,
  chapters: SlideTextsStep["chapters"],
  seconds: number,
  host: Host,
): SceneFile[] {
  const { engine } = getEngine(capabilities);
  const paragraphs = chapters.flat().map(({ text, sentences }) => ({ text, sentences: new Uint32Array(sentences) }));
  const { size, lines } = withProjectFonts(video, host, () =>
    engine.slideLayout(paragraphs, video.language, { role: "body", slant: "upright" }),
  );
  let at = 0;
  return chapters.flatMap((own) => {
    const from = at;
    at += own.length;
    return own.length === 0 ? [] : [slideTextScene(lines.slice(from, at), video, size, seconds, host)];
  });
}
