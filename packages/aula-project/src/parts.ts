// The lazy parts of a video (ADR 16): each chapter and the thumbnail is `() => import()`, and the
// bundler splits the code at each. The page imports the entry of the bundle to list the videos and
// draw the thumbnails, so no chapter module may load with the entry or with the file of another
// lazy part (a thumbnail). The metafile of esbuild tells which modules load with each output file
// and which module imports which (`bundleGraph`), and the engine finds the chapters that break
// the rule (`static-chapters`): aula reads no code of the author, and draws nothing.

import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type Diagnostic,
  getEngineMemoized,
  type RepositoryFacts,
  type RepositoryInfo,
  type RunStorageCapability,
  type TreeFile,
} from "aula-engine";

import { type Bundle, bundleGraph } from "./bundle.ts";
import { REPOSITORY_ENTRY, type LocalVideo } from "./workspace.ts";

/** The error `chapter-static-import` of each of `projects` in `bundle`, by its id: at each chapter
 * whose module loads with the entry file, or with the file of a lazy part that is not a chapter
 * (a thumbnail). */
export async function partFindings(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  bundle: Pick<Bundle, "entry" | "metafile" | "imports">,
  projects: readonly Pick<LocalVideo, "id" | "file" | "place" | "chapterPlaces">[],
): Promise<Map<string, Diagnostic[]>> {
  const engine = await getEngineMemoized(capabilities);
  const videos = projects.map(({ id, file, place, chapterPlaces }) => ({
    id,
    file,
    place,
    chapters: [...chapterPlaces],
  }));
  const graph = bundleGraph(bundle.metafile, bundle.entry, bundle.imports);
  const found = engine.engine.staticChapters(graph, videos);
  return new Map(projects.map((project, i) => [project.id, found[i] ?? []]));
}

/** The facts of the repository of `bundle` for the rules of the theme. `repository` gives its entry
 * and theme modules and its folder (paths from the root of the tree; `theme` is none when it is a
 * package), the root of the tree, and the working directory. `files` are the files of its folder. */
export async function repositoryFacts(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  bundle: Pick<Bundle, "entry" | "metafile" | "imports">,
  videos: readonly Pick<LocalVideo, "id" | "file" | "place" | "chapterPlaces">[],
  repository: RepositoryInfo,
  files: TreeFile[],
): Promise<RepositoryFacts> {
  const engine = await getEngineMemoized(capabilities);
  const graph = bundleGraph(bundle.metafile, bundle.entry, bundle.imports);
  return engine.engine.repositoryFactsOf(
    { ...graph, imports: graph.imports.filter((module) => module.module !== REPOSITORY_ENTRY) },
    videos.map(({ id, file, place, chapterPlaces }) => ({ id, file, place, chapters: [...chapterPlaces] })),
    repository,
    files,
  );
}
