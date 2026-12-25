// The videos of a tree of files, as the web app runs them: the entry module of its repository, a video
// (`AulaVideo`) or a playlist (`AulaPlaylist`), in the order of `videos`. Each load imports the built
// bundle with the caller's `LoadFile`, and runs the chapters on the engine with the same functions as the CLI.

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";

import * as Engine from "@beff/aula";
import {
  type Either,
  fault,
  chapterNames,
  definedAt,
  diagnosticOf,
  type Host,
  getEngine,
  getEngineMemoized,
  importUserModule,
  propertyOf,
  runUserCode,
  error,
  type ChapterText,
  type Diagnostic,
  type Location,
  type Narration,
  type DrawnTimeline,
  narrationScript,
  savedScript,
  type NarrationScript,
  type AssetsCapability,
  type RunStorageCapability,
  type SceneFile,
} from "aula-engine";
import type { VideoScript } from "aula-engine/contract";
import { withProjectFonts } from "@beff/aula";
import { dirname, ENTRY_HINT, type RepositoryTree, type Tree, type RepositoryBundle } from "./bundle.ts";

import type { Pauses, PlayerTheme } from "./video-types.ts";
import { Parsers } from "./parsers.ts";
import { slideTextScene } from "./slide-text.ts";
import { type DrawnThumbnail, placeOf, thumbnailModule, thumbnailScene } from "./thumbnail.ts";

/** Imports an output file of a bundle: the host has written them (`linkBundle` of `Site` gives each its
 * URLs of the provided packages). It imports the file `path` (a path from the folder of the
 * bundle): its exports, and the URL its stack frames carry (the caller maps them back through the
 * file's source map). */
export type LoadFile = (path: string) => Promise<{ url: string; exports: unknown }>;

/** One project of the repository, as the engine runs it. `walk`, `script`, `render`,
 * `thumbnail` and `slideTexts` run the code of the video: call them in an open `videoRun`. */
export interface LocalVideo {
  /** The id of the video (`AulaVideo({ id })`): its URL. */
  id: string;
  /** `AulaVideo({ linkId })`. */
  linkId: string | null | undefined;
  /** The file of its `AulaVideo` call, as the host names it (in a repository: its path from the
   * root, such as `01-intro/video.ts`). */
  file: string;
  /** The place of its `AulaVideo` call. */
  place: Location;
  /** The id of its playlist (`ResolvedVideo.playlist`). */
  playlist: string;
  title: string;
  /** The music of `AulaVideo({ music })`: false, or the seed of its bed and the track of its
   * theme (`theme.music.track`, #1379), fixed for the build. */
  music: Engine.ResolvedMusic;
  /** The initial narrator. */
  narrator: string;
  prebuiltVoices: readonly string[];
  /** The language of the narration of the video: the `language` of its repository's `aula.json`. */
  language: Engine.NarrationLanguage;
  /** The captions of the theme of the video: the video's value of the player's captions setting. */
  captions: Engine.Theme["captions"];
  /** The pauses of the theme of the video: the video's value of the player's pauses setting. */
  pauses: Pauses;
  /** The text of the notice of the video (`theme.picture.notice`), for the Markdown of the article and `llms.txt`:
   * null or undefined for none. */
  notice: string | null | undefined;
  /** Chapter count, the title card included. */
  chapters: number;
  /** The title of each chapter: the project title (the title card), then each heading. */
  titles: string[];
  /** The name of each chapter: `title`, then the id of each chapter (`chapterNames`). */
  names: string[];
  /** Reads the files that chapter `index` asks for (the clips of the `embed` items, and the pictures
   * of `m.Image`: a move makes them), before `render` draws it. `walk` finds them. A host
   * with synchronous files has none. */
  readChapter?: ((index: number) => Promise<void>) | null | undefined;
  /** Runs the moves of chapter `index` with no clock and no frames, so that the host sees the files
   * that they ask for. `readChapter` calls it. */
  walk?: ((index: number) => void) | null | undefined;
  /** The narration script with the pauses `pauses` (the pauses of the theme by default): from the
   * script file of the bundle of the video, or, in a command, from the chapters' texts. A Left has the
   * diagnostics of the texts. The project makes the script with the pauses of the theme one time and keeps it: each
   * caller gets the same value, so its type is read-only. */
  script(pauses?: Pauses | null | undefined): Either<Diagnostic[], { script: NarrationScript }>;
  /** The files that the video plays: the clip and the picture of each `embed`, by their paths from the repository. A
   * Left has the diagnostics of the chapters. */
  clips(): Either<Diagnostic[], string[]>;
  /** Chapter `index` drawn against its narration: a Left has the diagnostics. */
  render(index: number, narration: Narration): Either<Diagnostic[], DrawnChapter>;
  /** The place of the `AulaChapter` call of each loaded chapter: the entry of the site must not load
   * its module (`chapter-static-import`). */
  chapterPlaces: Location[];
  /** The error of each chapter (from 1) whose module did not load: call it in an open `videoRun`. */
  unloaded(): Map<number, Diagnostic[]>;
  /** The module that `AulaVideo({ thumbnail })` imports; a Left has the diagnostics. */
  thumbnailModule(): Promise<Either<Diagnostic[], unknown>>;
  /** The thumbnail of `module` (the module of `thumbnailModule`): the scene of one frame; a Left
   * has the diagnostics. */
  thumbnail(module: unknown): Either<Diagnostic[], DrawnThumbnail>;
  /** The scene of the texts of the slides of a chapter, whose paragraphs are `paragraphs` (slide-text.ts). */
  slideTexts(paragraphs: readonly string[]): SceneFile;
}

/** A chapter drawn against its narration. */
interface DrawnChapter {
  /** The scene, with its pictures. */
  scene: SceneFile;
  /** The timeline of the chapter (`ChapterRun.timeline`). */
  timeline: DrawnTimeline;
  /** The background of its theme: the clips of its `embed` items sit on it. */
  background: string;
  /** A warning at each move that the narration waits for 1 second or more. */
  warnings: Diagnostic[];
}

/** The name of a frame's file in a repository: its path from the root, or undefined for a URL. */
const fileName = (file: string): string | undefined | null => (/^[a-z][a-z0-9+.-]*:/.test(file) ? undefined : file);

/** The host of a repository whose code runs from bundles: `frames` maps the bundles' frames back to
 * the repository's files (paths from its root), and a frame in any other script (a URL) is glue.
 * An imported file has its path from the root of the tree too (`assetModule`), and `media` reads
 * it. There are no other files to look at, so each path is taken as a file. */
export const bundledRepositoryHost = (frames: Host["frames"], media?: Host["media"] | null | undefined): Host => ({
  frames,
  name: fileName,
  exists: () => true,
  ...(media ? { media } : {}),
});

/** The videos of a repository, in order, with their chapters not loaded (`loadProject`), and what
 * its root gives the site: its kind, its title, its description and its playlists (`ResolvedRoot` of
 * `@beff/aula`). */
export interface LoadedRepository {
  root: Engine.ResolvedRoot["kind"];
  title: string;
  description: string | null | undefined;
  /** The playlists, in order: each with the ids of its videos. */
  playlists: readonly Engine.ResolvedPlaylist[];
  videos: Engine.LazyVideo[];
}

/** The `aula.json` a bundle was built from (#1435, #1433), as the synthetic bundle entry
 * exports it: the file's display path, the `entry` and `theme` fields as written, and the
 * display paths of both modules (from the root of the bundle). */
export interface DeclaredModules {
  file: string;
  entryWritten: string;
  themeWritten: string;
  entryPath: string;
  themePath: string;
  /** The `language` field of `aula.json` (#1429, #1449, #1418). */
  language: Engine.NarrationLanguage;
  /** The `warningsAreErrors` field of `aula.json`, false when it has none. */
  warningsAreErrors: boolean;
}

/** The declared modules of a bundled module's exports (`__aulaJson`). A bundle can come from an earlier
 * build or from a server, so a record that is missing or does not parse throws naming `__aulaJson` and each
 * failure: a missing field is never read as another value or another language. */
export function declaredModulesOf(exports: unknown): DeclaredModules {
  const value: unknown = propertyOf(exports, "__aulaJson");
  const parsed = Parsers.BundledAulaJson.safeParse(value);
  if (!parsed.success) {
    return fault(`the bundle's __aulaJson does not have its format: ${printErrors(parsed.errors)}`, "report it");
  }
  const { entry, theme, ...rest } = parsed.data;
  return { ...rest, entryWritten: entry, themeWritten: theme };
}

/** The synthetic entry module of the bundle of a repository (#1435). */
export const REPOSITORY_ENTRY = "aula-entry.ts";

/** `tree` with a synthetic entry module (`REPOSITORY_ENTRY`) that re-exports the entry module that
 * `declared` names and also exports its theme module (#1435, #1433), so the bundle carries both
 * and `loadBuiltVideos` applies the theme under the entry's parts. The synthetic entry stands
 * at the root of the tree. It reads each `default` from the namespace of its module: a module with no
 * default export gives undefined, which `entryVideos` reports. */
export function declaredEntryTree(tree: Tree, declared: DeclaredModules): RepositoryTree {
  const { entryWritten, themeWritten, ...rest } = declared;
  const text = [
    `import * as theme from ${JSON.stringify(`./${declared.themePath}`)};`,
    `import * as entry from ${JSON.stringify(`./${declared.entryPath}`)};`,
    `export default entry.default;`,
    `export const __aulaJson = ${JSON.stringify({ ...rest, entry: entryWritten, theme: themeWritten })};`,
    `export const __aulaTheme = theme.default;`,
    "",
  ].join("\n");
  return {
    folder: dirname(declared.file),
    read: (file) => (file === REPOSITORY_ENTRY ? Promise.resolve(text) : tree.read(file)),
  };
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

/** Loads the videos of an already-built `RepositoryBundle` without touching any bundler: gets the
 * engine (`getEngineMemoized(capabilities)`), then the videos of its entry file (`entryVideos`). With `rules`, the theme `rules` of each video
 * stays (`aula check`); without it, the site and the page check nothing. */
export async function loadBuiltVideos(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  bundled: Pick<RepositoryBundle, "entry">,
  host: Host,
  load: LoadFile,
  rules?: boolean | null | undefined,
): Promise<Either<Diagnostic[], LoadedRepository>> {
  await getEngineMemoized(capabilities);
  const loaded = await entryVideos(capabilities, bundled, host, load);
  if (loaded._tag === "Left") return loaded;
  const videos =
    rules === true
      ? loaded.right.videos
      : loaded.right.videos.map((video) => ({ ...video, theme: { ...video.theme, rules: {} } }));
  return { _tag: "Right", right: { ...loaded.right, videos } };
}

/** The videos of the entry file of an already-built `RepositoryBundle`: it imports the file through
 * `load` (the host has written its files), and resolves each video for its own repository part, language
 * and warnings-are-errors mode. It loads no chapter. The caller has an aula run open (`videoRun`). */
export async function entryVideos(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  bundled: Pick<RepositoryBundle, "entry">,
  host: Host,
  load: LoadFile,
): Promise<Either<Diagnostic[], LoadedRepository>> {
  await getEngineMemoized(capabilities);
  const loaded = await importUserModule(() => load(bundled.entry));
  if (loaded._tag === "Left")
    return { _tag: "Left", left: [diagnosticOf(capabilities, loaded.left, REPOSITORY_ENTRY, host)] };
  const exported = propertyOf(loaded.right.exports, "default");
  const declared = declaredModulesOf(loaded.right.exports);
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
  // The theme part and the language of the repository's aula.json (#1433, #1429).
  const shownTheme = host.name(declared.themePath) ?? declared.themePath;
  const part = themePartOf(
    { file: shownFile, written: declared.themeWritten, module: shownTheme },
    propertyOf(loaded.right.exports, "__aulaTheme"),
  );
  if (part._tag === "Left") return { _tag: "Left", left: part.left };
  const { language, warningsAreErrors } = declared;
  const inputs = { repositoryTheme: part.right, language, warningsAreErrors };
  const listed = runUserCode(() => Engine.resolveVideos(exported, inputs));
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

/** The text of each paragraph of the chapters of `script`, by index, the title card first with none. */
export const paragraphsOf = (script: NarrationScript): string[][] =>
  script.map((cues) => cues.filter((cue) => cue.kind === "paragraph").map((cue) => cue.text));

/** The text of the first paragraph of `project`, or null when it has none (or its text does not
 * read). */
export function firstParagraph(project: Pick<LocalVideo, "script">): string | null | undefined {
  const script = project.script();
  if (script._tag === "Left") return null;
  for (const cue of script.right.script.flat()) if (cue.kind === "paragraph") return cue.text;
  return null;
}

/** The fields of the theme of `project` that the player reads (`BuildState.theme`, #1158): the
 * build sends them when it loads the video, and the article has them in its data. */
export const playerTheme = (
  project: Pick<LocalVideo, "narrator" | "prebuiltVoices" | "language" | "captions" | "pauses" | "notice">,
): PlayerTheme => ({
  narrator: project.narrator,
  prebuiltVoices: project.prebuiltVoices,
  language: project.language,
  captions: project.captions,
  pauses: project.pauses,
  notice: project.notice,
});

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

/** `video` with its chapters, run on the engine, on `host`, with the script file `script` of its bundle
 * (`localProject`); a Left has the error of an import or of a chapter module. */
export async function loadProject(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  video: Engine.LazyVideo,
  host: Host,
  script?: VideoScript | null | undefined,
): Promise<Either<Diagnostic[], LocalVideo>> {
  await getEngineMemoized(capabilities);
  const loaded = await loadedVideo(capabilities, video, host);
  return loaded._tag === "Left"
    ? loaded
    : { _tag: "Right", right: localProject(capabilities, loaded.right, host, script) };
}

/** One resolved video, run on the engine, on `host`. Its narration script is the file `script` of its bundle: a
 * player never makes it again. With no `script` (a command) it comes from the text of the chapters, which needs
 * the text data of the language (`textEngine`). The drawing of a chapter needs none. */
export function localProject(
  capabilities: Capabilities<RunStorageCapability>,
  definition: Engine.ResolvedVideo,
  host: Host,
  saved?: VideoScript | null | undefined,
): LocalVideo {
  const count = definition.chapters.length + 1;
  /** The text of each chapter that the engine reads, or the diagnostics of every chapter that it
   * cannot read. */
  const reads = (): Either<Diagnostic[], ChapterText[]> => {
    const runs: ChapterText[] = [];
    const failed: Diagnostic[] = [];
    for (const i of definition.chapters.keys()) {
      const { value, diagnostics } = Engine.readChapter(definition, i + 1, { host });
      if (value == null) failed.push(...diagnostics);
      else runs.push(value);
    }
    return failed.length > 0 ? { _tag: "Left", left: failed } : { _tag: "Right", right: runs };
  };
  /** The one size of the texts of the slides of this video, and the lines of each paragraph by its text: the
   * engine's `slideLayout` of all its paragraphs in the body face of the theme, computed for the
   * first chapter and kept for the rest. */
  let slideLayout: { size: number; lines: Map<string, string[]> } | undefined | null;
  const scriptWith = (narration: Engine.Theme["narration"]): ReturnType<LocalVideo["script"]> => {
    if (saved != null) return { _tag: "Right", right: { script: savedScript(capabilities, saved, narration) } };
    const read = reads();
    if (read._tag === "Left") return read;
    const made = narrationScript(
      capabilities,
      { titleParts: definition.titleParts, theme: { narration }, language: definition.language },
      read.right,
    );
    return { _tag: "Right", right: { script: made } };
  };
  /** The script with the pauses of the theme, after its first use. */
  let themeScript: ReturnType<LocalVideo["script"]> | null | undefined;
  const script: LocalVideo["script"] = (pauses) => {
    const { narration } = definition.theme;
    if (pauses != null) return scriptWith({ ...narration, ...pauses });
    themeScript ??= scriptWith(narration);
    return themeScript;
  };
  const place = definedAt(definition, host);
  return {
    id: definition.id,
    linkId: definition.linkId,
    file: place.file,
    place: { file: place.file, line: place.line, col: place.col },
    playlist: definition.playlist,
    title: definition.title,
    music: definition.music,
    narrator: definition.theme.narration.narrator,
    prebuiltVoices: definition.theme.narration.prebuiltVoices ?? [definition.theme.narration.narrator],
    language: definition.language,
    captions: definition.theme.captions,
    pauses: {
      paragraphPauseSeconds: definition.theme.narration.paragraphPauseSeconds,
      sentencePauseSeconds: definition.theme.narration.sentencePauseSeconds,
    },
    notice: Engine.noticeText(definition.theme.picture.notice),
    chapters: count,
    titles: [definition.title, ...definition.chapters.map((c) => c.heading)],
    names: chapterNames(definition),
    script,
    clips: () => {
      const read = [...definition.chapters.keys()].map((i) => Engine.chapterClips(definition, i + 1, { host }));
      const failed = read.flatMap(({ value, diagnostics }) => (value == null ? diagnostics : []));
      if (failed.length > 0) return { _tag: "Left", left: failed };
      return { _tag: "Right", right: read.flatMap(({ value }) => value?.clips ?? []) };
    },
    walk: (index) => {
      Engine.walkChapter(definition, index, { host });
    },
    slideTexts: (own) =>
      withProjectFonts(definition, host, () => {
        if (slideLayout == null) {
          const read = script();
          const all = read._tag === "Right" ? paragraphsOf(read.right.script).flat() : [];
          const laid = getEngine(capabilities).engine.slideLayout(all, { role: "body", slant: "upright" });
          slideLayout = { size: laid.size, lines: new Map(all.map((text, i) => [text, laid.lines[i] ?? []])) };
        }
        const { size, lines } = slideLayout;
        const known = own.map((text) => lines.get(text) ?? fault(`the script has no paragraph "${text}"`, "report it"));
        return slideTextScene(known, definition.theme, size);
      }),
    chapterPlaces: definition.chapters.flatMap((chapter, i) => {
      if (definition.unloaded.has(i + 1)) return [];
      const frame = definedAt(chapter, host);
      return [{ file: frame.file, line: frame.line, col: frame.col }];
    }),
    unloaded: () =>
      new Map(
        [...definition.unloaded].map((index) => [index, Engine.walkChapter(definition, index, { host }).diagnostics]),
      ),
    thumbnailModule: () => thumbnailModule(capabilities, definition, host),
    thumbnail: (module) => thumbnailScene(definition, module, host),
    render: (index, narration) => {
      const run = Engine.renderChapter(definition, index, { host, narration, drawOnly: true });
      if (!run.ok || run.value == null) return { _tag: "Left", left: run.diagnostics };
      const { scene, timeline, diagnostics } = run.value;
      return {
        _tag: "Right",
        right: {
          scene,
          timeline,
          background: definition.theme.picture.background,
          warnings: diagnostics,
        },
      };
    },
  };
}
