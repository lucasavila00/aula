// The messages between `lonim web` (web/scenes.ts) and its scene processes (web/child.ts),
// over Node IPC. src/parsers.ts builds the Beff validators of both directions.

import type { ChapterText, Diagnostic } from "@beff/lonim/text";

import type { Project } from "../project.ts";

/** The options of a render pass, as `RunnerLike.buildChapter` takes them. */
export interface SceneBuildOptions {
  fps: number;
  lint: boolean;
  cues: string | null;
  text: ChapterText | null;
  lottiePath: string | null;
}

/** A request to a scene process. Its answer has the same `id`. */
export type SceneRequest =
  | { id: number; kind: "projects" }
  | { id: number; kind: "chapterText"; slug: string; index: number }
  | { id: number; kind: "buildChapter"; slug: string; index: number; metaJson: string; options: SceneBuildOptions };

/** The result of a request, or the error it threw (with its diagnostics when it threw Problems). */
export type SceneResult =
  | { kind: "projects"; projects: Project[] }
  | { kind: "chapterText"; ok: boolean; diagnostics: Diagnostic[]; text?: ChapterText | undefined }
  | { kind: "buildChapter"; ok: boolean; diagnostics: Diagnostic[]; frames: number }
  | { kind: "error"; message: string; diagnostics?: Diagnostic[] | undefined };

/** The answer of a scene process: the result, and the files of every module it has imported
 * outside `node_modules` (real paths), so that `lonim web` watches their folders. */
export interface SceneAnswer {
  id: number;
  result: SceneResult;
  modules: string[];
}
