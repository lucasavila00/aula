// The lazy parts of a video (ADR 16): each chapter and the thumbnail is `() => import()`, and the
// bundler splits the code at each. The page imports the entry of the bundle to list the videos and
// draw the thumbnails, so no chapter module may load with the entry or with the file of another
// lazy part (a thumbnail). The bundle tells which modules load with each output file
// and which module imports which (`graph`), and the engine finds the chapters that break
// the rule (`static-chapters`): aula reads no code of the author, and draws nothing.

import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type Diagnostic,
  getEngineMemoized,
  type RepositoryFacts,
  type RepositoryInfo,
  type RunStorageCapability,
} from "aula-engine";
import type { RepositoryBundle } from "aula-engine/site";

import { REPOSITORY_ENTRY, type LocalVideo } from "./loaded-repository.ts";

/** The error `chapter-static-import` of each of `projects` in `bundle`, by its id: at each chapter
 * whose module loads with the entry file, or with the file of a lazy part that is not a chapter
 * (a thumbnail). */
export async function partFindings(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  { graph }: Pick<RepositoryBundle, "graph">,
  projects: readonly Pick<LocalVideo, "id" | "file" | "place" | "chapterPlaces">[],
): Promise<Map<string, Diagnostic[]>> {
  const engine = await getEngineMemoized(capabilities);
  const videos = projects.map(({ id, file, place, chapterPlaces }) => ({
    id,
    file,
    place,
    chapters: [...chapterPlaces],
  }));
  const found = engine.engine.staticChapters(graph, videos);
  return new Map(projects.map((project, i) => [project.id, found[i] ?? []]));
}

/** The facts of the repository of `bundle` for the rules of the theme. `repository` gives its entry
 * and theme modules and its folder (paths from the root of the tree), the root of the tree, and the working directory. `files` are the paths of its files. */
export async function repositoryFacts(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  { graph }: Pick<RepositoryBundle, "graph">,
  videos: readonly Pick<LocalVideo, "id" | "file" | "place" | "chapterPlaces">[],
  repository: RepositoryInfo,
  files: string[],
): Promise<RepositoryFacts> {
  const engine = await getEngineMemoized(capabilities);
  return engine.engine.repositoryFactsOf(
    { ...graph, imports: graph.imports.filter((module) => module.module !== REPOSITORY_ENTRY) },
    videos.map(({ id, file, place, chapterPlaces }) => ({ id, file, place, chapters: [...chapterPlaces] })),
    repository,
    files,
  );
}
