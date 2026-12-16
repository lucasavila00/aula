// The lazy parts of a video (ADR 16): each chapter and the thumbnail is `() => import()`, and the
// bundler splits the code at each. The page imports the entry of the bundle to list the videos and
// draw the thumbnails, so no chapter module may load with the entry or with the file of another
// lazy part (a thumbnail). The metafile of esbuild tells which modules load with each output file
// and which module imports which: aula reads no code of the author, and draws nothing.

import { type Diagnostic, error, type Location } from "aula-engine";

import { type Bundle, importersOf, lazyOutputs, loadedInputs } from "./bundle.ts";
import type { LocalVideo } from "./workspace.ts";

/** The error `chapter-static-import` of each of `projects` in `bundle`, by its id: at each chapter
 * whose module loads with the entry file, or with the file of a lazy part that is not a chapter
 * (a thumbnail). */
export function partFindings(
  bundle: Pick<Bundle, "entry" | "metafile">,
  projects: readonly Pick<LocalVideo, "id" | "file" | "chapterPlaces">[],
): Map<string, Diagnostic[]> {
  const chapters = new Set(projects.flatMap((project) => project.chapterPlaces.map((place) => place.file)));
  const roots = [
    bundle.entry,
    ...[...lazyOutputs(bundle.metafile, bundle.entry)].flatMap(([module, output]) =>
      chapters.has(module) ? [] : [output],
    ),
  ];
  const loaded = new Set(roots.flatMap((root) => [...loadedInputs(bundle.metafile, root)]));
  return new Map(
    projects.map((project) => [
      project.id,
      project.chapterPlaces.flatMap((place) => (loaded.has(place.file) ? [staticChapter(bundle, project, place)] : [])),
    ]),
  );
}

/** The error `chapter-static-import` of the chapter at `place`: a module that loads with the
 * entry imports it with an `import` statement. */
function staticChapter(
  bundle: Pick<Bundle, "metafile">,
  project: Pick<LocalVideo, "id" | "file">,
  place: Location,
): Diagnostic {
  const importers = importersOf(bundle.metafile, place.file);
  const by = importers.length === 0 ? "an import statement" : `an import statement in ${importers.join(", ")}`;
  return error(
    `video ${project.id}: the chapter module ${place.file} loads with the entry of the site: ${by} imports it`,
    {
      code: "chapter-static-import",
      location: place,
      hint: `write chapters: [() => import("${relativeTo(project.file, place.file)}")], and import the chapter nowhere else`,
    },
  );
}

/** The path of `file` from the folder of `from` (two paths from the root), as an import writes it. */
function relativeTo(from: string, file: string): string {
  const folder = from.split("/").slice(0, -1);
  const parts = file.split("/");
  let same = 0;
  while (same < folder.length && same < parts.length - 1 && folder[same] === parts[same]) same++;
  const up = folder.length - same;
  return `${up === 0 ? "./" : "../".repeat(up)}${parts.slice(same).join("/")}`;
}
