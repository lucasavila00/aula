// The lazy parts of a video (ADR 16): each chapter and the thumbnail is `() => import()`, and the
// bundler splits the code at each. The page imports the entry of the bundle to list the videos and
// draw the thumbnails, so no chapter module may load with the entry or with a thumbnail module.
// The metafile of the bundler tells which modules load with each output file: aula reads no code
// of the author.

import { type Diagnostic, error, fault, type Host, type Location } from "aula-engine";

import { type Bundle, loadedInputs } from "./bundle.ts";
import { thumbnailFile } from "./thumbnail.ts";
import type { LocalVideo } from "./workspace.ts";

/** The diagnostics of the lazy parts of each of `projects` in `bundle`, by its id: those of its
 * thumbnail (Node draws it, so it catches its errors, ADR 10), and `chapter-static-import` at each
 * chapter whose module loads with the entry file or with the file of a thumbnail module. */
export async function partFindings(
  bundle: Pick<Bundle, "entry" | "outputs" | "statics">,
  projects: readonly Pick<LocalVideo, "id" | "file" | "chapterPlaces" | "thumbnailModule" | "thumbnail">[],
  host: Host,
): Promise<Map<string, Diagnostic[]>> {
  const modules = await Promise.all(projects.map((project) => project.thumbnailModule()));
  const thumbnails = new Set(
    modules.flatMap((module) => (module._tag === "Right" ? (thumbnailFile(module.right, host) ?? []) : [])),
  );
  const roots = [
    bundle.entry,
    ...Object.entries(bundle.outputs).flatMap(([path, output]) =>
      output.entry != null && thumbnails.has(output.entry) ? [path] : [],
    ),
  ];
  const loaded = new Set(roots.flatMap((root) => [...loadedInputs(bundle.outputs, root)]));
  return new Map(
    projects.map((project, i) => {
      const module = modules[i] ?? fault(`no thumbnail module of the video ${project.id}`);
      const drawn = module._tag === "Left" ? module : project.thumbnail(module.right);
      const found = project.chapterPlaces.flatMap((place) =>
        loaded.has(place.file) ? [staticChapter(bundle, project, place)] : [],
      );
      return [project.id, [...(drawn._tag === "Left" ? drawn.left : []), ...found]];
    }),
  );
}

/** The error `chapter-static-import` of the chapter at `place`: a module that loads with the
 * entry imports it with an `import` statement. */
function staticChapter(
  bundle: Pick<Bundle, "statics">,
  project: Pick<LocalVideo, "id" | "file">,
  place: Location,
): Diagnostic {
  const importers = Object.entries(bundle.statics).flatMap(([file, imports]) =>
    imports.includes(place.file) ? [file] : [],
  );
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
