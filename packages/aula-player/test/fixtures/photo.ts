// A photo, and a video with it, for the tests of the render.
import { readFileSync } from "node:fs";

import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
import { readChapter, renderChapter } from "@beff/aula/commands";
import { resolvedVideo, textOf } from "@beff/aula/test";
import { type Host, type SceneFile, stackFrames } from "aula-engine";
import { estimateNarration, fileAsset, pageEngine } from "aula-engine/test";

const tested = await pageEngine();

/** The photo of the image-scene example, as the one file of `photoHost`. */
const PHOTO = new Uint8Array(
  readFileSync(new URL(import.meta.resolve("fixture-videos/image-scene/pictures/photo.png"))),
);

/** A host whose one file is `photo.png`. */
export const photoHost: Host = {
  frames: (made: Error) => stackFrames(tested, made),
  name: (file) => file,
  exists: () => true,
  media: (file) => (file === "photo.png" ? { size: PHOTO.length, read: () => PHOTO } : undefined),
};

/** A scene with the photo in it, and the same scene with the photo's bytes after its PNG
 * signature zeroed, so the sampler's PNG decoder faults (#1326); and the title card, a
 * scene with no picture. */
export async function photoScenes(): Promise<{ good: SceneFile; bad: SceneFile; card: SceneFile }> {
  const chapter = AulaChapter({
    id: "bank",
    heading: say`A bank in two columns`,
    metaphor: "two columns",
    ambientMotion: "off",
    timeline: () => [
      paragraph({}, {}),
      say`A photo appears.`,
      show`a photo fades in``25%`((s) => {
        s.play(m.FadeIn(m.Image(fileAsset("photo.png"))));
      }),
    ],
  });
  const project = await resolvedVideo({ title: "Still", chapters: [chapter] });
  const read = readChapter(project, 1, { host: photoHost });
  if (read.value == null) throw new Error("chapter 1 did not read");
  const narration = estimateNarration(tested, project, [textOf(project, 0), read.value], 1);
  const good = renderChapter(project, 1, { host: photoHost, narration }).value?.scene;
  if (good == null) throw new Error("chapter 1 did not draw");
  const card = renderChapter(project, 0, { host: photoHost, narration }).value?.scene;
  if (card == null) throw new Error("the title card did not draw");
  const bad = structuredClone(good);
  const picture = bad.pictures[0];
  if (picture == null) throw new Error("the scene has no picture");
  picture.bytes.fill(0, 8);
  return { good, bad, card };
}
