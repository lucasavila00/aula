// The videos of a command. Each load imports the modules that `aula.json` names, with the caller's `LoadModule`, and runs
// the chapters on the engine.

import type { Capabilities } from "@beff/diy";

import type { LazyVideo, ResolvedVideo, ThemeFile, VideoInputs, VideoPart } from "@beff/aula";
import { resolveChapters, resolveVideo, themePartProblems } from "@beff/aula/commands";
import {
  diagnosticOf,
  type Host,
  getEngineMemoized,
  importUserModule,
  propertyOf,
  runUserCode,
  error,
  type Diagnostic,
  type AssetsCapability,
  type RunProject,
  type RunStorageCapability,
} from "aula-engine";
import type { Either } from "aula-contract/either";

/** Imports the module `file` of a project, as `RunProject` names it: its exports. */
export type LoadModule = (file: string) => Promise<unknown>;

/** The error of the default export of the module `name`. */
const badModule = (name: string, message: string, hint?: string | null | undefined): Diagnostic =>
  error(message, { code: "bad-module", location: { file: name, line: 1, col: 0 }, hint });

/** The theme part that the module `path` exports (#1433). A Left has the error of the import, or what is wrong in the
 * theme. */
async function themePartOf(
  capabilities: Capabilities<RunStorageCapability>,
  path: string,
  host: Host,
  load: LoadModule,
): Promise<Either<Diagnostic[], ThemeFile>> {
  const loaded = await importUserModule(async () => await load(path));
  if (loaded._tag === "Left") return { _tag: "Left", left: [diagnosticOf(capabilities, loaded.left, "", host)] };
  const name = host.name(path) ?? path;
  const exported = propertyOf(loaded.right, "default");
  if (typeof exported !== "object" || exported == null || Array.isArray(exported)) {
    const hint = "write `export default { ... }` with the fields of the theme, or `export default {}`";
    return { _tag: "Left", left: [badModule(name, "the default export of the module is not a theme", hint)] };
  }
  const problems = themePartProblems(exported).map(({ message, hint }) => badModule(name, message, hint));
  if (problems.length > 0) return { _tag: "Left", left: problems };
  // `themePartProblems` has validated the export as a theme part above.
  return { _tag: "Right", right: { id: path, part: exported } };
}

/** The module `file` of a chapter or a drawing, which loads later. */
export const partOf = (file: string, load: LoadModule): VideoPart => ({
  file,
  load: async (): Promise<unknown> => await load(file),
});

/** The theme parts of the modules `paths`, in order. */
export async function themesOf(
  capabilities: Capabilities<RunStorageCapability>,
  paths: readonly (string | null | undefined)[],
  host: Host,
  load: LoadModule,
): Promise<Either<Diagnostic[], ThemeFile[]>> {
  const themes: ThemeFile[] = [];
  for (const path of paths) {
    if (path == null) continue;
    const theme = await themePartOf(capabilities, path, host, load);
    if (theme._tag === "Left") return theme;
    themes.push(theme.right);
  }
  return { _tag: "Right", right: themes };
}

/** The videos of `project`, in order, with their chapters not loaded (`loadedVideo`): it imports only their themes. A Left of a
 * video has the errors of its themes, and the other videos load. A Left of all has those of the theme of the project. The
 * caller has an aula run open (`videoRun`). */
export async function projectVideos(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  project: RunProject,
  host: Host,
  load: LoadModule,
): Promise<Either<Diagnostic[], Either<Diagnostic[], LazyVideo>[]>> {
  await getEngineMemoized(capabilities);
  const { language, warningsAreErrors } = project;
  const first = await themesOf(capabilities, [project.theme], host, load);
  if (first._tag === "Left") return first;
  const videos: Either<Diagnostic[], LazyVideo>[] = [];
  for (const { theme, playlistTheme, thumbnail, intro, chapters, ...video } of project.videos) {
    const themes = await themesOf(capabilities, [playlistTheme, theme], host, load);
    if (themes._tag === "Left") {
      videos.push(themes);
      continue;
    }
    const inputs: VideoInputs = {
      ...video,
      themes: [...first.right, ...themes.right],
      thumbnail: partOf(thumbnail, load),
      intro: intro == null ? null : partOf(intro, load),
      chapters: chapters.map((chapter) => partOf(chapter, load)),
      language,
      warningsAreErrors,
    };
    const made = runUserCode(() => resolveVideo(inputs));
    videos.push(
      made._tag === "Left"
        ? { _tag: "Left", left: [diagnosticOf(capabilities, made.left, video.place.id, host)] }
        : made,
    );
  }
  return { _tag: "Right", right: videos };
}

/** `video` with its chapters (`resolveChapters`); a Left has the error of two chapters with one id. */
export async function loadedVideo(
  capabilities: Capabilities<RunStorageCapability>,
  video: LazyVideo,
  host: Host,
): Promise<Either<Diagnostic[], ResolvedVideo>> {
  const loaded = await importUserModule(() => resolveChapters(video));
  if (loaded._tag === "Left")
    return { _tag: "Left", left: [diagnosticOf(capabilities, loaded.left, video.place.id, host)] };
  return loaded;
}
