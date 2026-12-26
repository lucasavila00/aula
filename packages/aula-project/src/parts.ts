// The lazy parts of a video (ADR 16): each chapter and the thumbnail is `() => import()`, and the
// loader reads its module only when something asks for it. A command loads the entry to list the videos and
// the thumbnails to draw them, so no chapter module may load with the entry or with another
// lazy part (a thumbnail). The loader tells which modules loaded, and which module imports which
// (`ModuleGraph`), and the engine finds the chapters that break
// the rule (`static-chapters`).

import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type Diagnostic,
  getEngineMemoized,
  type ModuleGraph,
  type RepositoryFacts,
  type RepositoryInfo,
  type RunStorageCapability,
} from "aula-engine";

import { REPOSITORY_ENTRY, type LocalVideo } from "./loaded-repository.ts";

/** The error `chapter-static-import` of each of `projects`, by its id: at each chapter
 * whose module loads with the entry, or with a lazy part that is not a chapter
 * (a thumbnail). `graph` has the modules that the run loaded. */
export async function partFindings(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  graph: ModuleGraph,
  projects: readonly Pick<LocalVideo, "id" | "file" | "place" | "chapterPlaces">[],
): Promise<Map<string, Diagnostic[]>> {
  const engine = await getEngineMemoized(capabilities);
  const videos = projects.map(({ id, file, place, chapterPlaces }) => ({
    id,
    file,
    place,
    chapters: [...chapterPlaces],
    checked: true,
  }));
  const found = engine.engine.staticChapters(graph, videos);
  return new Map(projects.map((project, i) => [project.id, found[i] ?? []]));
}

/** The facts of the repository for the rules of the theme, from the modules `graph` that the run loaded. `repository` gives its entry
 * and theme modules and its folder (paths from the root of the tree), the root of the tree, and the working directory. `files` are the paths of its files, or null
 * when the command does not check each video. */
export async function repositoryFacts(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  graph: ModuleGraph,
  videos: readonly (Pick<LocalVideo, "id" | "file" | "place" | "chapterPlaces"> & { checked: boolean })[],
  repository: RepositoryInfo,
  files: string[] | null | undefined,
): Promise<RepositoryFacts> {
  const engine = await getEngineMemoized(capabilities);
  return engine.engine.repositoryFactsOf(
    { ...graph, imports: graph.imports.filter((module) => module.module !== REPOSITORY_ENTRY) },
    videos.map(({ id, file, place, chapterPlaces, checked }) => ({
      id,
      file,
      place,
      chapters: [...chapterPlaces],
      checked,
    })),
    repository,
    files,
  );
}
