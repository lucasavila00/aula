// The steps of the work on one chapter of a video. A step takes data and gives data, and needs no other chapter. The
// program (crates/aula-runtime/src/chapters.rs) starts them, each in an isolate of the run.

import type { ResolvedVideo } from "@beff/aula";
import { checkChapter, readChapter, renderChapter } from "@beff/aula/commands";
import {
  type ChapterDrawing,
  type ChapterDrawn,
  type ChapterRead,
  type ChapterStep,
  type Diagnostic,
  fault,
  type Host,
  type PreviewDrawn,
  type SceneDrawn,
  type SceneFile,
  type DrawingAnswer,
} from "aula-engine";
import type { Either } from "aula-contract/either";

/** What a step on a chapter gives, and its files. */
export interface ChapterMade {
  value: ChapterRead | readonly Diagnostic[] | ChapterDrawn | SceneDrawn | PreviewDrawn;
  /** With `keeps` as `files`: the scene. With `scene` and `pictures`: the scene, then the file of each of its pictures. */
  bytes?: Uint8Array[] | null | undefined;
}

/** The bytes of `scene`, then those of each of its pictures, and their names. */
const sceneBytes = ({ bytes, pictures }: SceneFile): { pictures: string[]; bytes: Uint8Array[] } => ({
  pictures: pictures.map(({ name }) => name),
  bytes: [bytes, ...pictures.map((picture) => picture.bytes)],
});

/** What the drawing of an `AulaDrawing` gives, and its files as those of `sceneBytes`. */
export interface DrawingMade {
  value: DrawingAnswer;
  bytes?: Uint8Array[] | null | undefined;
}

/** The answer for `scene`, the drawing of an `AulaDrawing`. */
export function drawingAnswer(scene: Either<Diagnostic[], SceneFile>): DrawingMade {
  if (scene._tag === "Left") return { value: { diagnostics: scene.left, pictures: [] } };
  const { pictures, bytes } = sceneBytes(scene.right);
  return { value: { diagnostics: [], pictures }, bytes };
}

/** Draws `chapter` of `project` on its narration. */
function drawn(project: ResolvedVideo, chapter: number, { narration, keeps }: ChapterDrawing, host: Host): ChapterMade {
  const { ok, value, diagnostics } = renderChapter(project, chapter, {
    host,
    narration,
    scene: keeps !== "timeline",
  });
  if (!ok || value == null) return { value: { diagnostics, pictures: [] } };
  const { pace, scene } = value;
  const timeline = { ...value.timeline, moves: [...value.timeline.moves] };
  if (keeps === "scene" || keeps === "pictures") {
    const { pictures, bytes } = sceneBytes(scene ?? fault(`no scene of chapter ${String(chapter)}`));
    return { value: { diagnostics, timeline, pictures }, bytes };
  }
  return { value: { diagnostics, timeline, pace }, bytes: scene == null ? [] : [scene.bytes] };
}

/** Does `step` on its chapter of `project`, whose other chapters need no load. */
export function chapterStep(project: ResolvedVideo, step: ChapterStep, host: Host): ChapterMade {
  if (step.step === "draw") return drawn(project, step.chapter, step, host);
  if (step.step === "order")
    return { value: checkChapter(project, step.chapter, { host, text: step.text }).diagnostics };
  const { value, diagnostics } = readChapter(project, step.chapter, { host });
  return { value: { text: value, diagnostics } };
}
