import type { ChapterRun, ProjectDefinition, SceneRun } from "../../aula-core/dist/index.js";
import type { ChapterText, Diagnostic } from "../../aula-core/dist/text.js";
import type {
  ChapterResult,
  Host,
  ReadOptions,
  RenderOptions,
  StackFrame,
} from "../../aula-core/dist/run.js";
import type { renderScene as RenderSceneSync } from "../../aula-core/dist/run.js";

export type { ChapterResult, Host, ReadOptions, RenderOptions, StackFrame };

export declare function readChapter(
  project: Pick<ProjectDefinition, "title" | "chapters" | "lexicon" | "call">,
  index: number,
  options?: ReadOptions,
): Promise<ChapterResult<ChapterText>>;

export declare function checkChapter(
  project: Pick<ProjectDefinition, "title" | "chapters" | "lexicon" | "theme" | "card" | "call">,
  index: number,
  options?: ReadOptions,
): Promise<ChapterResult<{ diagnostics: Diagnostic[] }>>;

export declare function checkLexicon(
  project: Pick<ProjectDefinition, "lexicon" | "call">,
  options?: ReadOptions,
): Promise<Diagnostic[]>;

export declare function checkTitle(
  project: Pick<ProjectDefinition, "titleParts" | "titleCall" | "call">,
  options?: ReadOptions,
): Promise<Diagnostic[]>;

export declare function renderChapter(
  project: Pick<ProjectDefinition, "title" | "chapters" | "lexicon" | "theme" | "card" | "call">,
  index: number,
  options: RenderOptions,
): Promise<ChapterResult<ChapterRun>>;

export declare function renderScene(...args: Parameters<typeof RenderSceneSync>): Promise<SceneRun>;
