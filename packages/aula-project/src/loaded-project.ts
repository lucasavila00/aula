// The videos of a command: the modules that `aula.json` names. Each load imports the entry, a module that aula writes, with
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
  type Diagnostic,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import type { RunProject } from "aula-engine/site";
import { placeOf } from "./thumbnail.ts";

/** Imports the entry of a project: its default export has the exports of each module of `RunProject`, by its path. */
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

/** What each video of `project` has from its `aula.json` (#1433, #1429): the theme of the project, the language and the
 * warnings-are-errors mode. `exports` are those of the entry. */
export function projectInputs(
  { theme, language, warningsAreErrors }: RunProject,
  exports: unknown,
  host: Host,
): Either<Diagnostic[], Omit<Engine.VideoInputs, "id" | "playlistTheme">> {
  const part = themePartOf(exports, theme, host);
  if (part._tag === "Left") return part;
  return { _tag: "Right", right: { projectTheme: part.right, language, warningsAreErrors } };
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
  const inputs = projectInputs(project, loaded.right, host);
  if (inputs._tag === "Left") return inputs;
  const videos: Engine.LazyVideo[] = [];
  for (const { id, module, playlistTheme } of project.videos) {
    const video = defaultOf(loaded.right, module);
    const name = host.name(module) ?? module;
    if (!Engine.isAulaVideo(video)) {
      const message = `the default export of ${name}, the module of the video ${id}, is not an AulaVideo`;
      const hint = "write `export default AulaVideo({ title, music, thumbnail, chapters })`";
      return { _tag: "Left", left: [badModule(name, message, hint)] };
    }
    const theme = playlistTheme == null ? null : themePartOf(loaded.right, playlistTheme, host);
    if (theme?._tag === "Left") return theme;
    const made = runUserCode(() => Engine.resolveVideo(video, { ...inputs.right, id, playlistTheme: theme?.right }));
    if (made._tag === "Left") return { _tag: "Left", left: [diagnosticOf(capabilities, made.left, name, host)] };
    videos.push(made.right);
  }
  return { _tag: "Right", right: videos };
}

/** `video` with its chapters (`resolveChapters`); a Left has the error of an import or of a chapter
 * module. */
export async function loadedVideo(
  capabilities: Capabilities<RunStorageCapability>,
  video: Engine.LazyVideo,
  host: Host,
): Promise<Either<Diagnostic[], Engine.ResolvedVideo>> {
  const loaded = await importUserModule(() => Engine.resolveChapters(video));
  if (loaded._tag === "Left")
    return { _tag: "Left", left: [diagnosticOf(capabilities, loaded.left, placeOf(video, host).file, host)] };
  return loaded;
}
