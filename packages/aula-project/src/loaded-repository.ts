// The videos of a tree of files: the entry module of its repository, a video
// (`AulaVideo`) or a playlist (`AulaPlaylist`), in the order of `videos`. Each load imports the entry
// with the caller's `LoadEntry`, and runs the chapters on the engine.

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
import type { DeclaredRepository } from "aula-engine/site";
import { placeOf } from "./thumbnail.ts";

/** The hint of an entry module whose default export is not a video or a playlist. */
const ENTRY_HINT =
  "write `export default AulaVideo({ id, title, music, chapters })`, `export default AulaPlaylist({ id, title, videos })` or `export default AulaLibrary({ id, title, playlists })`";

/** Imports the entry of a repository: the default export is that of the module `entry` of `aula.json`, and `__aulaTheme` is
 * that of the module `theme`. */
export type LoadEntry = () => Promise<unknown>;

/** The videos of a repository, in order, with their chapters not loaded (`loadedVideo`), and what
 * its root gives the site: its kind, its title, its description and its playlists (`ResolvedRoot` of
 * `@beff/aula`). */
interface LoadedRepository {
  root: Engine.ResolvedRoot["kind"];
  title: string;
  description: string | null | undefined;
  /** The playlists, in order: each with the ids of its videos. */
  playlists: readonly Engine.ResolvedPlaylist[];
  videos: Engine.LazyVideo[];
}

/** The theme part of a theme module's default export (#1433), validated as a part of a theme.
 * A Left is the `bad-entry` diagnostics, naming the `aula.json` that declares it (`source.file`,
 * display path), when the export is not a theme part. `source.module` is where the error points. */
function themePartOf(
  source: { file: string; written: string; module: string },
  exported: unknown,
): Either<Diagnostic[], Engine.ThemePart> {
  const diagnostic = (detail: string): Diagnostic =>
    error(`${source.file} declares theme "${source.written}": ${detail}`, {
      code: "bad-entry",
      location: { file: source.module, line: 1, col: 0 },
    });
  if (exported == null) {
    return {
      _tag: "Left",
      left: [
        error(`${source.module} has no default export: ${source.file} declares it as the theme`, {
          code: "bad-entry",
          location: { file: source.module, line: 1, col: 0 },
          hint: "write `export default { ... }` with the fields of the theme, or `export default {}`",
        }),
      ],
    };
  }
  const prefix = `${source.file}: `;
  const problems = Engine.themePartProblems(source.file, exported, "theme").map((problem) =>
    diagnostic(problem.message.startsWith(prefix) ? problem.message.slice(prefix.length) : problem.message),
  );
  if (problems.length > 0) return { _tag: "Left", left: problems };
  // `checkThemePart` has validated the export as a theme part above.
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

/** What the `aula.json` of a repository gives its videos (#1433, #1429): its theme part, its language and its
 * warnings-are-errors mode. `exports` are the exports of the entry. */
export function videoInputs(
  declared: DeclaredRepository,
  exports: unknown,
  host: Host,
): Either<Diagnostic[], Engine.VideoInputs> {
  const { language, warningsAreErrors, theme: written } = declared;
  const file = host.name(declared.file) ?? declared.file;
  const module = host.name(declared.themePath) ?? declared.themePath;
  const part = themePartOf({ file, written, module }, propertyOf(exports, "__aulaTheme"));
  if (part._tag === "Left") return part;
  return { _tag: "Right", right: { repositoryTheme: part.right, language, warningsAreErrors } };
}

/** The videos of the entry of the repository `declared`: it imports the entry through
 * `load`, and resolves each video for its own repository part, language
 * and warnings-are-errors mode. It loads no chapter. The caller has an aula run open (`videoRun`). */
export async function entryVideos(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  declared: DeclaredRepository,
  host: Host,
  load: LoadEntry,
): Promise<Either<Diagnostic[], LoadedRepository>> {
  await getEngineMemoized(capabilities);
  const loaded = await loadEntry(capabilities, host, load);
  if (loaded._tag === "Left") return loaded;
  const exported = propertyOf(loaded.right, "default");
  const at = host.name(declared.entryPath) ?? declared.entryPath;
  const shownFile = host.name(declared.file) ?? declared.file;
  if (!Engine.isAulaVideo(exported) && !Engine.isAulaPlaylist(exported) && !Engine.isAulaLibrary(exported)) {
    return {
      _tag: "Left",
      left: [
        error(
          exported == null
            ? `${at} has no default export: ${shownFile} declares it as the entry`
            : `the default export of ${at} is not an AulaVideo, an AulaPlaylist or an AulaLibrary, as ${shownFile} declares it as entry`,
          { code: "not-entry", location: { file: at, line: 1, col: 0 }, hint: ENTRY_HINT },
        ),
      ],
    };
  }
  const inputs = videoInputs(declared, loaded.right, host);
  if (inputs._tag === "Left") return inputs;
  const listed = runUserCode(() => Engine.resolveVideos(exported, inputs.right));
  if (listed._tag === "Left") return { _tag: "Left", left: [diagnosticOf(capabilities, listed.left, at, host)] };
  const tree = listed.right;
  return {
    _tag: "Right",
    right: {
      root: tree.kind,
      title: tree.title,
      description: tree.description,
      playlists: tree.playlists,
      videos: tree.videos,
    },
  };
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
