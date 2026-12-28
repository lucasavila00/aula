// The videos of a command. Each load imports the entry, a module that aula writes, with
// the caller's `LoadEntry`, and runs the chapters on the engine.

import type { Capabilities } from "@beff/diy";

import * as Engine from "@beff/aula";
import {
  type Either,
  diagnosticOf,
  type Host,
  getEngineMemoized,
  importUserModule,
  propertyOf,
  runUserCode,
  error,
  fault,
  type Diagnostic,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import type { RunProject } from "aula-engine/site";

/** Imports the entry of a project: its default export has the exports of each theme, by its path, and `parts` the functions that import the chapters
 * and the thumbnails. */
export type LoadEntry = () => Promise<unknown>;

/** The default export of the module `path`, from `exports`, those of the entry. */
const defaultOf = (exports: unknown, path: string): unknown =>
  propertyOf(propertyOf(propertyOf(exports, "default"), path), "default");

/** The error of the default export of the module `name`. */
const badModule = (name: string, message: string, hint?: string | null | undefined): Diagnostic =>
  error(message, { code: "bad-module", location: { file: name, line: 1, col: 0 }, hint });

/** The theme part that the theme module `path` exports (#1433). A Left has what is wrong in it. */
function themePartOf(exports: unknown, path: string, host: Host): Either<Diagnostic[], Engine.ThemePart> {
  const name = host.name(path) ?? path;
  const exported = defaultOf(exports, path);
  if (exported == null) {
    const hint = "write `export default { ... }` with the fields of the theme, or `export default {}`";
    return { _tag: "Left", left: [badModule(name, `the theme ${name} has no default export`, hint)] };
  }
  const problems = Engine.themePartProblems(name, exported, "theme").map(({ message }) => badModule(name, message));
  if (problems.length > 0) return { _tag: "Left", left: problems };
  // `themePartProblems` has validated the export as a theme part above.
  return { _tag: "Right", right: exported };
}

/** The exports of the entry, which it imports through `load`. A Left has the error of the import. */
export async function loadEntry(
  capabilities: Capabilities<RunStorageCapability>,
  host: Host,
  load: LoadEntry,
): Promise<Either<Diagnostic[], unknown>> {
  const loaded = await importUserModule(load);
  if (loaded._tag === "Left") return { _tag: "Left", left: [diagnosticOf(capabilities, loaded.left, "", host)] };
  return { _tag: "Right", right: loaded.right };
}

/** The part at `path`, a chapter or a thumbnail: the entry has the function that imports it. */
export function partOf(exports: unknown, path: string): Engine.VideoPart {
  const load = propertyOf(propertyOf(exports, "parts"), path);
  if (typeof load !== "function") fault(`the entry has no part ${path}`, "report it");
  return { file: path, load: async (): Promise<unknown> => await load() };
}

/** The theme parts of the modules `paths`, in order. `exports` are those of the entry. */
export function themesOf(
  exports: unknown,
  paths: readonly (string | null | undefined)[],
  host: Host,
): Either<Diagnostic[], Engine.ThemePart[]> {
  const themes: Engine.ThemePart[] = [];
  for (const path of paths) {
    if (path == null) continue;
    const theme = themePartOf(exports, path, host);
    if (theme._tag === "Left") return theme;
    themes.push(theme.right);
  }
  return { _tag: "Right", right: themes };
}

/** The videos of `project`, in order, with their chapters not loaded (`loadedVideo`): it imports the entry through `load`.
 * The caller has an aula run open (`videoRun`). */
export async function projectVideos(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  project: RunProject,
  host: Host,
  load: LoadEntry,
): Promise<Either<Diagnostic[], Engine.LazyVideo[]>> {
  await getEngineMemoized(capabilities);
  const loaded = await loadEntry(capabilities, host, load);
  if (loaded._tag === "Left") return loaded;
  const exports = loaded.right;
  const { language, warningsAreErrors } = project;
  const videos: Engine.LazyVideo[] = [];
  for (const { theme, playlistTheme, thumbnail, chapters, ...video } of project.videos) {
    const themes = themesOf(exports, [project.theme, playlistTheme, theme], host);
    if (themes._tag === "Left") return themes;
    const inputs: Engine.VideoInputs = {
      ...video,
      themes: themes.right,
      thumbnail: partOf(exports, thumbnail),
      chapters: chapters.map((chapter) => partOf(exports, chapter)),
      language,
      warningsAreErrors,
    };
    const made = runUserCode(() => Engine.resolveVideo(inputs));
    if (made._tag === "Left")
      return { _tag: "Left", left: [diagnosticOf(capabilities, made.left, video.place.file, host)] };
    videos.push(made.right);
  }
  return { _tag: "Right", right: videos };
}

/** `video` with its chapters (`resolveChapters`); a Left has the error of two chapters with one id. */
export async function loadedVideo(
  capabilities: Capabilities<RunStorageCapability>,
  video: Engine.LazyVideo,
  host: Host,
): Promise<Either<Diagnostic[], Engine.ResolvedVideo>> {
  const loaded = await importUserModule(() => Engine.resolveChapters(video));
  if (loaded._tag === "Left")
    return { _tag: "Left", left: [diagnosticOf(capabilities, loaded.left, video.place.file, host)] };
  return loaded;
}
