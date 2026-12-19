// The lazy parts of a video (ADR 16): each chapter and the thumbnail is `() => import()`, and the
// bundler splits the code at each. The page imports the entry of the bundle to list the videos and
// draw the thumbnails, so no chapter module may load with the entry or with the file of another
// lazy part (a thumbnail). The metafile of esbuild tells which modules load with each output file
// and which module imports which (`bundleGraph`), and the engine finds the chapters that break
// the rule (`static-chapters`): aula reads no code of the author, and draws nothing.

import type { Capabilities } from "@beff/diy";
import { type AssetsCapability, type Diagnostic, getEngineMemoized, type RunStorageCapability } from "aula-engine";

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

/** The warnings `repository-layout` and `repository-import` of the repository of `bundle`, at the
 * `AulaVideo` and `AulaChapter` calls and the import statements. None for a repository of one
 * video. `repository` gives the entry and theme modules (paths from the root of the tree; `theme`
 * is none when it is a package) and whether the root is a series or a library. */
export async function repositoryWarnings(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  bundle: Pick<Bundle, "entry" | "metafile" | "imports">,
  videos: readonly Pick<LocalVideo, "id" | "file" | "place" | "chapterPlaces">[],
  repository: {
    entry: string;
    theme?: string | null | undefined;
    series: boolean;
    root?: string | null | undefined;
  },
): Promise<Diagnostic[]> {
  const engine = await getEngineMemoized(capabilities);
  const graph = bundleGraph(bundle.metafile, bundle.entry, bundle.imports);
  const listed = videos.map(({ id, file, place, chapterPlaces }) => ({
    id,
    file,
    place,
    chapters: [...chapterPlaces],
  }));
  return engine.engine.repositoryWarnings(
    { ...graph, imports: graph.imports.filter((module) => module.module !== REPOSITORY_ENTRY) },
    listed,
    {
      entry: repository.entry,
      theme: repository.theme,
      series: repository.series,
      root: repository.root ?? "",
    },
  );
}
