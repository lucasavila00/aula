// The lazy parts of a video (ADR 16): each chapter and the thumbnail is `() => import()`, and the
// bundler splits the code at each. The page imports the entry of the bundle to list the videos and
// draw the thumbnails, so no chapter module may load with the entry or with the file of another
// lazy part (a thumbnail). The metafile of esbuild tells which modules load with each output file
// and which module imports which (`bundleGraph`), and the engine finds the chapters that break
// the rule (`static-chapters`): aula reads no code of the author, and draws nothing.

import type { Capabilities } from "@beff/diy";
import { type AssetsCapability, type Diagnostic, getEngineMemoized, type RunStorageCapability } from "aula-engine";

import { type Bundle, bundleGraph } from "./bundle.ts";
import type { LocalVideo } from "./workspace.ts";

/** The error `chapter-static-import` of each of `projects` in `bundle`, by its id: at each chapter
 * whose module loads with the entry file, or with the file of a lazy part that is not a chapter
 * (a thumbnail). */
export async function partFindings(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  bundle: Pick<Bundle, "entry" | "metafile">,
  projects: readonly Pick<LocalVideo, "id" | "file" | "chapterPlaces">[],
): Promise<Map<string, Diagnostic[]>> {
  const engine = await getEngineMemoized(capabilities);
  const videos = projects.map(({ id, file, chapterPlaces }) => ({ id, file, chapters: [...chapterPlaces] }));
  const found = engine.engine.staticChapters(bundleGraph(bundle.metafile, bundle.entry), videos);
  return new Map(projects.map((project, i) => [project.id, found[i] ?? []]));
}
