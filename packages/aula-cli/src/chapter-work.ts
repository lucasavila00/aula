// The steps of the work on one chapter of a video. A step takes data and gives data, and needs no other chapter. The
// program (crates/aula-runtime/src/chapters.rs) starts them, each in an isolate of the run.

import { checkChapter, readChapter, renderChapter, type ResolvedVideo } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type ChapterDrawing,
  type ChapterDrawn,
  type ChapterRead,
  type ChapterStep,
  type Diagnostic,
  type DrawnTimeline,
  engineCues,
  fault,
  getEngine,
  type Host,
  type MediaSource,
  type PreviewDrawn,
  type RunStorageCapability,
  type SceneFile,
  takesFile,
} from "aula-engine";
import { timeChapter } from "aula-voice";

/** One chapter drawn on its narration, for JavaScript (`keeps` is `scene`). After an error it has only the findings. */
export interface ChapterDraw {
  diagnostics: Diagnostic[];
  timeline?: DrawnTimeline | null | undefined;
  scene?: SceneFile | null | undefined;
}

/** What a step on a chapter gives, and its files. */
export interface ChapterMade {
  value: ChapterRead | readonly Diagnostic[] | ChapterDraw | ChapterDrawn | PreviewDrawn;
  /** With `keeps` as `files`: the scene, then each picture and each clip that it shows. With `pictures`: the scene, then the
   * file of each of its pictures. */
  bytes?: Uint8Array[] | null | undefined;
}

/** True for a file that a chapter shows: a picture or a clip, not a font. */
const isShown = (path: string): boolean => takesFile("m.Image", path) || takesFile("embed", path);

/** `host` with its `media` wrapped to keep the source of each picture and clip that it reads. */
function recordingHost(host: Host, files: Map<string, MediaSource>): Host {
  const media = host.media;
  if (media == null) return host;
  return {
    ...host,
    media: (file) => {
      const source = media(file);
      if (source != null && isShown(file)) files.set(file, source);
      return source;
    },
  };
}

/** The bytes of `scene`, then those of each of its pictures, and their names. */
export const sceneBytes = ({ bytes, pictures }: SceneFile): { pictures: string[]; bytes: Uint8Array[] } => ({
  pictures: pictures.map(({ name }) => name),
  bytes: [bytes, ...pictures.map((picture) => picture.bytes)],
});

/** Draws `chapter` of `project` on its narration. */
function drawn(
  capabilities: Capabilities<RunStorageCapability>,
  project: ResolvedVideo,
  chapter: number,
  { cues, times, keeps }: ChapterDrawing,
  host: Host,
): ChapterMade {
  const media = new Map<string, MediaSource>();
  const { sampleRate } = getEngine(capabilities).catalog;
  const { ok, value, diagnostics } = renderChapter(project, chapter, {
    host: keeps === "files" ? recordingHost(host, media) : host,
    narration: timeChapter(capabilities, engineCues(cues), times, sampleRate),
    scene: keeps !== "timeline",
  });
  if (!ok || value == null) return { value: { diagnostics, pictures: [] } };
  const { timeline, pace, scene } = value;
  if (keeps === "scene") {
    const made = scene ?? fault(`no scene of chapter ${String(chapter)}`);
    return { value: { diagnostics, timeline, scene: { bytes: made.bytes, pictures: made.pictures } } };
  }
  if (keeps === "pictures") {
    const { pictures, bytes } = sceneBytes(scene ?? fault(`no scene of chapter ${String(chapter)}`));
    const { frames, width, height, stills, paragraphs } = timeline;
    return { value: { diagnostics, timeline: { frames, width, height, stills, paragraphs }, pictures }, bytes };
  }
  const { samples, frames, narration, moves, clips } = timeline;
  const checked = { sampleRate: timeline.sampleRate, samples, frames, narration, moves: [...moves], clips };
  const files = [...media.values()].map((file) => new Uint8Array(file.read()));
  return { value: { diagnostics, timeline: checked, pace }, bytes: scene == null ? [] : [scene.bytes, ...files] };
}

/** Does `step` on its chapter of `project`, whose other chapters need no load. */
export function chapterStep(
  capabilities: Capabilities<RunStorageCapability>,
  project: ResolvedVideo,
  step: ChapterStep,
  host: Host,
): ChapterMade {
  if (step.step === "draw") return drawn(capabilities, project, step.chapter, step, host);
  if (step.step === "order")
    return { value: checkChapter(project, step.chapter, { host, text: step.text }).diagnostics };
  const { value, diagnostics } = readChapter(project, step.chapter, { host });
  return { value: { text: value, diagnostics } };
}
