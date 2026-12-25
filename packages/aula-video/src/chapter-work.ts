// The work on one chapter of a video. Each step takes data and gives data, and needs no other chapter: an isolate of its
// own can do it (`chapter-isolates.ts` of aula-cli), and the steps of the chapters run at the same time. What counts over
// chapters (their order, the narration script, the findings of the video) is in check.ts and video-timeline.ts.

import { checkChapter, readChapter, renderChapter, type ResolvedVideo } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type ChapterText,
  type Diagnostic,
  type DrawnTimeline,
  type Either,
  getEngine,
  type Host,
  type MediaSource,
  type Narration,
  type Pace,
  type RunStorageCapability,
  type SceneFile,
  type ScriptCue,
  settled,
  takesFile,
} from "aula-engine";
import { cueTime, type NarratorCapability, type Timing } from "aula-voice";

/** What the read of a chapter gives: its text, or none when it did not load, and the findings. */
export interface ChapterRead {
  text: ChapterText | null | undefined;
  diagnostics: Diagnostic[];
  /** The findings of the rules of the text. */
  rules: Diagnostic[];
}

/** One chapter drawn on its narration. After an error it has only the findings. */
export interface ChapterDraw {
  diagnostics: Diagnostic[];
  timeline?: DrawnTimeline | null | undefined;
  pace?: Pace | null | undefined;
  /** True when it drew a formula. */
  formula: boolean;
  /** Its scene, when the caller asks for it. */
  scene?: SceneFile | null | undefined;
  /** The bytes of the pictures and the clips that it shows, when the caller asks for them. */
  files?: Uint8Array[] | null | undefined;
}

/** What `draw` gives next to the timeline: nothing, the scene, or the scene and the files that it shows. */
export type DrawKeeps = "timeline" | "scene" | "files";

/** The steps of the work on a chapter. A video is its id, and a chapter its index: 0 is the title card. */
export interface ChapterWork {
  /** Reads the text of the chapter, and checks it. */
  read(video: string, chapter: number): Promise<ChapterRead>;
  /** Runs the moves in order with no clock (`checkChapter`), on the text of `read`: the findings. */
  order(video: string, chapter: number, text: ChapterText | null | undefined): Promise<Diagnostic[]>;
  /** The predicted time of each of `cues`: none for a cue with no spoken words. The files of the default voice of the
   * language are in the asset cache. */
  time(video: string, cues: readonly ScriptCue[]): Promise<(Timing | null | undefined)[]>;
  /** Draws the chapter on its narration, with the notice of `voice`. */
  draw(video: string, chapter: number, narration: Narration, voice: string, keeps: DrawKeeps): Promise<ChapterDraw>;
}

/** The results of `running`, in their order. An error is the first one in that order, and not the first in time. */
export async function inChapterOrder<T>(running: readonly Promise<T>[]): Promise<T[]> {
  const ended = await Promise.all(running.map(settled));
  return ended.map((one: Either<unknown, T>) => {
    if (one._tag === "Left") throw one.left;
    return one.right;
  });
}

/** True for a file that a chapter shows: a picture or a clip, not a font. */
const isShown = (path: string): boolean => takesFile("m.Image", path) || takesFile("embed", path);

/** `host` with its `media` wrapped to keep the source of each picture and clip that it reads. */
function recordingHost(host: Host, files: Map<string, MediaSource>): Host {
  const media = host.media;
  if (media == null) return host;
  return {
    ...host,
    media: (path) => {
      const source = media(path);
      if (source != null && isShown(path)) files.set(path, source);
      return source;
    },
  };
}

/** The work on the chapters of the videos that `projectOf` gives by their ids, done here. */
export function chapterWork(
  capabilities: Capabilities<AssetsCapability | NarratorCapability | RunStorageCapability>,
  projectOf: (video: string) => ResolvedVideo,
  host: Host,
): ChapterWork {
  const engine = getEngine(capabilities);
  return {
    read: async (video, chapter) => {
      const project = projectOf(video);
      const { value, diagnostics } = readChapter(project, chapter, { host });
      return { text: value, diagnostics, rules: value == null ? [] : engine.engine.check(project.language, value) };
    },
    order: async (video, chapter, text) => checkChapter(projectOf(video), chapter, { host, text }).diagnostics,
    time: async (video, cues) => {
      const { language } = projectOf(video);
      const narrator = capabilities.narrator.of(engine.site.defaultVoice(language), language);
      return inChapterOrder(cues.map((cue) => cueTime(capabilities, cue, (sentence) => narrator.predict(sentence))));
    },
    draw: async (video, chapter, narration, voice, keeps) => {
      const media = new Map<string, MediaSource>();
      const run = renderChapter(projectOf(video), chapter, {
        host: keeps === "files" ? recordingHost(host, media) : host,
        narration,
        voice,
      });
      const value = run.ok ? run.value : null;
      if (value == null) return { diagnostics: run.diagnostics, formula: false };
      const { timeline, pace, formula, scene } = value;
      return {
        diagnostics: run.diagnostics,
        timeline,
        pace,
        formula,
        ...(keeps === "timeline" ? {} : { scene: { bytes: scene.bytes, pictures: scene.pictures } }),
        ...(keeps === "files" ? { files: [...media.values()].map((source) => new Uint8Array(source.read())) } : {}),
      };
    },
  };
}
