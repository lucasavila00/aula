// The steps of the work on one chapter of a video. A step takes data and gives data, and needs no other chapter. The
// program (crates/aula-runtime/src/chapters.rs) starts them, each in an isolate of the run.

import { checkChapter, readChapter, renderChapter, type ResolvedVideo } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type ChapterDrawing,
  type ChapterRead,
  type ChapterStep,
  type Diagnostic,
  type DrawnTimeline,
  engineCues,
  getEngine,
  type Host,
  type MediaSource,
  type Pace,
  type RunStorageCapability,
  type SceneFile,
  takesFile,
} from "aula-engine";
import { timeChapter } from "aula-voice";

/** One chapter drawn on its narration. After an error it has only the findings. */
export interface ChapterDraw {
  diagnostics: Diagnostic[];
  timeline?: DrawnTimeline | null | undefined;
  pace?: Pace | null | undefined;
  /** Its scene, when the caller asks for it. */
  scene?: SceneFile | null | undefined;
  /** The bytes of the pictures and the clips that it shows, when the caller asks for them. */
  files?: Uint8Array[] | null | undefined;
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

/** Draws `chapter` of `project` on its narration. */
function drawn(
  capabilities: Capabilities<RunStorageCapability>,
  project: ResolvedVideo,
  chapter: number,
  { cues, times, keeps }: ChapterDrawing,
  host: Host,
): ChapterDraw {
  const media = new Map<string, MediaSource>();
  const { sampleRate } = getEngine(capabilities).catalog;
  const run = renderChapter(project, chapter, {
    host: keeps === "files" ? recordingHost(host, media) : host,
    narration: timeChapter(capabilities, engineCues(cues), times, sampleRate),
    scene: keeps !== "timeline",
  });
  const value = run.ok ? run.value : null;
  if (value == null) return { diagnostics: run.diagnostics };
  const { timeline, pace, scene } = value;
  return {
    diagnostics: run.diagnostics,
    timeline,
    pace,
    ...(scene == null ? {} : { scene: { bytes: scene.bytes, pictures: scene.pictures } }),
    ...(keeps === "files" ? { files: [...media.values()].map((source) => new Uint8Array(source.read())) } : {}),
  };
}

/** Does `step` on its chapter of `project`, whose other chapters need no load. */
export function chapterStep(
  capabilities: Capabilities<RunStorageCapability>,
  project: ResolvedVideo,
  step: ChapterStep,
  host: Host,
): ChapterRead | Diagnostic[] | ChapterDraw {
  if (step.step === "draw") return drawn(capabilities, project, step.chapter, step, host);
  if (step.step === "order") return checkChapter(project, step.chapter, { host, text: step.text }).diagnostics;
  const { value, diagnostics } = readChapter(project, step.chapter, { host });
  return { text: value, diagnostics };
}
