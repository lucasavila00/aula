// The videos of a tree of files, as the web app runs them: the entry module of its root, a video
// (`AulaVideo`) or a series (`AulaSeries`), in the order of `videos`. Each load bundles the
// modules afresh from the files (aula-project), imports the bundle with the caller's
// `LoadFile`, and runs the chapters on the engine with the same functions as the CLI.

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";

import * as Engine from "@beff/aula";
import {
  type Either,
  fault,
  chapterNames,
  definedAt,
  diagnosticOf,
  type EngineClient,
  type Host,
  importUserModule,
  initText,
  propertyOf,
  runUserCode,
  error,
  type ChapterText,
  type Diagnostic,
  type Location,
  type Narration,
  type DrawnTimeline,
  narrationScript,
  paragraphTexts,
  type ScriptCue,
  Problems,
  wrongArgument,
  type EngineCapability,
  type TexCapability,
} from "aula-engine";
import { withProjectFonts } from "@beff/aula";
import { type Bundler, bundleWorkspace, ENTRY_HINT, noAulaJson, type Tree, type WorkspaceBundle } from "./bundle.ts";

import {
  slideTextFontSize,
  slideTextScene,
  viewsOf,
  type Listing,
  type Pauses,
  type PlayerTheme,
  type Series,
  type Video,
} from "aula-site";
import { Parsers } from "./parsers.ts";
import { attempt } from "./pool.ts";
import { placeOf, thumbnailModule, thumbnailScene } from "./thumbnail.ts";

/** True for the error of a title, heading or paragraph that is longer than the narrator reads at
 * one time. */
const isNarrationLimit = (d: Diagnostic): boolean => d.code === "limit-narration-text";
/** The files of a workspace: a tree, and its name (the opened zip or folder). */
export interface WorkspaceFiles extends Tree {
  name(): Promise<string>;
}

/** Imports an output file of a bundle: the host has written them (`linkBundle` gives each its
 * URLs of the provided packages). It imports the file `path` (a path from the folder of the
 * bundle): its exports, and the URL its stack frames carry (the caller maps them back through the
 * file's source map). */
export type LoadFile = (path: string) => Promise<{ url: string; exports: unknown }>;

/** One project of the workspace, as the engine runs it. `walk`, `script`, `texts`, `render`,
 * `thumbnail` and `slideText` run the code of the video: call them in an open `videoRun`. */
export interface LocalVideo {
  /** The id of the video (`AulaVideo({ id })`): its URL. */
  id: string;
  /** The file of its `AulaVideo` call, as the host names it (in a workspace: its path from the
   * root, such as `01-intro/video.ts`). `aula web` finds the video of a changed file with it. */
  file: string;
  /** The id of its series (`ResolvedVideo.series`). */
  series: string;
  title: string;
  /** True when `AulaVideo({ draft: true })`: a WIP project. Listings omit it unless
   * `--include-drafts`. */
  draft: boolean;
  /** The music of `AulaVideo({ music })`: false, or the seed of its bed and the track of its
   * theme (`theme.music.track`, #1379), fixed for the build. */
  music: Engine.ResolvedMusic;
  /** The voice that the theme of the video recommends: the voice of "Use recommended". */
  narrator: Engine.Voice;
  /** The voice that speaks the video (#1461): the run's voice that the video was resolved for. */
  voice: Engine.Voice;
  /** The language of the narration of the video: the `language` of its root's `aula.json`. */
  language: Engine.NarrationLanguage;
  /** The captions of the theme of the video: the video's value of the player's captions setting. */
  captions: Engine.Theme["captions"];
  /** The pauses of the theme of the video: the video's value of the player's pauses setting. */
  pauses: Pauses;
  /** The mode of the theme of the video (#1214): a forced mode wins over the player's mode setting. */
  mode: Engine.Theme["mode"];
  /** The page of the theme of the video (`theme.page`): the accent of the page in each mode. */
  page: Engine.Theme["page"];
  /** The background of the picture of the theme of the video: the colour of the player box. */
  background: Engine.Theme["picture"]["background"];
  /** The text of the notice of the theme of the video (`theme.picture.notice`): null for none. */
  notice: string | null | undefined;
  /** Chapter count, the title card included. */
  chapters: number;
  /** The title of each chapter: the project title (the title card), then each heading. */
  titles: string[];
  /** The name of each chapter: `title`, then the id of each chapter (`chapterNames`). */
  names: string[];
  /** `script` after it reads the files that the texts of the chapters ask for (the clips of the
   * `embed` items, in the web build), which the engine cannot read at once. It runs `script` once
   * when no file is missing. A host with synchronous files has none: the build calls `script`. */
  readScript?:
    | ((pauses?: Pauses | null | undefined) => Promise<Either<Diagnostic[], { script: ScriptCue[][] }>>)
    | null
    | undefined;
  /** Reads the files that the moves of chapter `index` ask for (the pictures of `m.Image`: a move
   * makes them, and `script` runs no move), before `render` draws it. `walk` finds them. A host
   * with synchronous files has none. */
  readChapter?: ((index: number) => Promise<void>) | null | undefined;
  /** Runs the moves of chapter `index` with no clock and no frames, so that the host sees the files
   * that they ask for. `readChapter` calls it. */
  walk?: ((index: number) => void) | null | undefined;
  /** The narration script of the engine, from the chapters' texts, with the pauses `pauses` (the
   * pauses of the theme by default); a Left has the diagnostics. */
  script(pauses?: Pauses | null | undefined): Either<Diagnostic[], { script: ScriptCue[][] }>;
  /** The text of each chapter (chapter 1 first): its heading and its paragraphs, with their notes;
   * a Left has the diagnostics. */
  texts(): Either<Diagnostic[], ChapterText[]>;
  /** Chapter `index` drawn against its narration; a Left has the diagnostics. */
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
  thumbnail(module: unknown): Either<Diagnostic[], Uint8Array<ArrayBuffer>>;
  /** The scene of a paragraph's slide text (#1262): its words, centred for the band, shaped with
   * the fonts of this video at the one size of the video (#1349). Undefined in a host that
   * gives none (the slides then have no text scene: the page falls back to no text over the
   * picture). */
  slideText?: ((text: string) => Uint8Array) | null | undefined;
}

/** A chapter drawn against its narration. */
interface DrawnChapter {
  /** The bytes of the scene. */
  scene: Uint8Array<ArrayBuffer>;
  /** The timeline of the chapter (`ChapterRun.timeline`). */
  timeline: DrawnTimeline;
  /** The background of its theme: the clips of its `embed` items sit on it. */
  background: string;
  /** A warning at each move that the narration waits for 1 second or more. */
  warnings: Diagnostic[];
}

/** The name of a frame's file in a workspace: its path from the root, or undefined for a URL. */
const workspaceName = (file: string): string | undefined | null =>
  /^[a-z][a-z0-9+.-]*:/.test(file) ? undefined : file;

/** The host of a workspace whose code runs from bundles: `frames` maps the bundles' frames back to
 * the workspace's files (paths from its root), and a frame in any other script (a URL) is glue.
 * An imported file has its path from the root of the tree too (`assetModule`), and `media` reads
 * it. There are no other files to look at, so each path is taken as a file. */
export const workspaceHost = (frames: Host["frames"], media?: Host["media"] | null | undefined): Host => ({
  frames,
  name: workspaceName,
  exists: () => true,
  ...(media ? { media } : {}),
});

/** The videos of a workspace, in order, with their chapters not loaded (`loadProject`), and what
 * its root gives the site: its kind, its title, its description and its series (`ResolvedRoot` of
 * `@beff/aula`). */
export interface LoadedWorkspace {
  root: Engine.ResolvedRoot["kind"];
  title: string;
  description: string | null | undefined;
  /** The series, in order: each with the ids of its videos. */
  series: readonly Engine.ResolvedSeries[];
  videos: Engine.LazyVideo[];
}

/** The `aula.json` a bundle was built from (#1435, #1433), as the synthetic bundle entry
 * exports it: the file's display path, the `entry` and `theme` fields as written, and the
 * display paths of both modules (from the root of the bundle; a `theme` package specifier
 * (#1444) stands as written). */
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

/** The declared modules of a bundled module's exports (`__aulaJson`). A bundle may be prebuilt
 * or served, so a record that is missing or does not parse throws naming `__aulaJson` and each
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

/** The synthetic entry module of the bundle of a root (#1435). */
export const ROOT_ENTRY = "aula-entry.ts";

/** True when the `theme` value `written` is a package specifier (#1444): it does not start
 * with `./` or `../`, so it is resolved like an import, never as a path. */
export function isThemeSpecifier(written: string): boolean {
  return !written.startsWith("./") && !written.startsWith("../");
}

/** `tree` with a synthetic entry module (`ROOT_ENTRY`) that re-exports the entry module that
 * `declared` names and also exports its theme module (#1435, #1433), so the bundle carries both
 * and `loadBuiltVideos` applies the theme under the entry's parts. The synthetic entry stands
 * at the root of the tree, so a `theme` package specifier (#1444) imports as written and the
 * bundler resolves it from the root folder, as Node does. */
export function declaredEntryTree(tree: Tree, declared: DeclaredModules): Tree {
  const theme = isThemeSpecifier(declared.themeWritten) ? declared.themeWritten : `./${declared.themePath}`;
  const { entryWritten, themeWritten, ...rest } = declared;
  const text = [
    `import theme from ${JSON.stringify(theme)};`,
    `export { default } from ${JSON.stringify(`./${declared.entryPath}`)};`,
    `export const __aulaJson = ${JSON.stringify({ ...rest, entry: entryWritten, theme: themeWritten })};`,
    `export const __aulaTheme = theme;`,
    "",
  ].join("\n");
  return { ...tree, read: (file: string) => (file === ROOT_ENTRY ? Promise.resolve(text) : tree.read(file)) };
}

/** The theme part of a theme module's default export (#1433), validated as a part of a theme.
 * Throws `bad-entry`, naming the `aula.json` that declares it (`source.file`, display path),
 * when the export is not a theme part. `source.module` is where the error points. */
export async function themePartOf(
  source: { file: string; written: string; module: string },
  exported: unknown,
): Promise<Engine.ThemePart> {
  const checked = await attempt(
    Promise.resolve().then(() => {
      if (exported == null) throw new Error("the theme must be an object of groups");
      Engine.checkThemePart(source.file, exported, new Error("aula.json theme"), "theme");
    }),
  );
  if (checked._tag === "Left") {
    const prefix = `${source.file}: `;
    const detail = checked.left.message.startsWith(prefix)
      ? checked.left.message.slice(prefix.length)
      : checked.left.message;
    throw new Problems([
      error(`${source.file} declares theme "${source.written}": ${detail}`, {
        code: "bad-entry",
        location: { file: source.module, line: 1, col: 0 },
      }),
    ]);
  }
  // `checkThemePart` has validated the export as a theme part above.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- validated by checkThemePart
  return exported as Engine.ThemePart;
}

/** Loads the videos of an already-built `WorkspaceBundle` without touching any bundler: gets the
 * engine (`getEngine`), then the videos of its entry file (`entryVideos`) and the text data of
 * their language. `engineLoaded` is called once the engine is ready. It does not wait for the G2P
 * data: the caller loads it (`initG2p`) before it reads the words of a chapter. */
export async function loadBuiltVideos(
  capabilities: Capabilities<EngineCapability | TexCapability>,
  bundled: Pick<WorkspaceBundle, "entry">,
  host: Host,
  load: LoadFile,
  voice: Engine.VideoInputs["voice"],
  engineLoaded?: (() => void) | null | undefined,
): Promise<Either<Diagnostic[], LoadedWorkspace>> {
  const engine = await capabilities.getEngine();
  engineLoaded?.();
  const loaded = await entryVideos(capabilities, bundled, host, load, voice);
  if (loaded._tag === "Right")
    await Promise.all([...new Set(loaded.right.videos.map((v) => v.language))].map((l) => initText(engine, l)));
  return loaded;
}

/** The videos of the entry file of an already-built `WorkspaceBundle`: it imports the file through
 * `load` (the host has written its files), and resolves each video for the voice of the run
 * `voice` (the viewer's pick, #1461). It loads no chapter. It imports the file outside an aula run,
 * and resolves the videos in an aula run (`videoRun`). */
export async function entryVideos(
  capabilities: Capabilities<EngineCapability | TexCapability>,
  bundled: Pick<WorkspaceBundle, "entry">,
  host: Host,
  load: LoadFile,
  voice: Engine.VideoInputs["voice"],
): Promise<Either<Diagnostic[], LoadedWorkspace>> {
  const engine = await capabilities.getEngine();
  const loaded = await importUserModule(() => load(bundled.entry));
  if (loaded._tag === "Left") return { _tag: "Left", left: [diagnosticOf(engine, loaded.left, ROOT_ENTRY, host)] };
  const exported = propertyOf(loaded.right.exports, "default");
  const declared = declaredModulesOf(loaded.right.exports);
  const at = declared.entryPath;
  if (!Engine.isAulaVideo(exported) && !Engine.isAulaSeries(exported) && !Engine.isAulaLibrary(exported)) {
    return {
      _tag: "Left",
      left: [
        error(
          `the default export of ${at} is not an AulaVideo, an AulaSeries or an AulaLibrary, as ${declared.file} declares it as entry`,
          { code: "not-entry", location: { file: at, line: 1, col: 0 }, hint: ENTRY_HINT },
        ),
      ],
    };
  }
  // The theme part and the language of the root's aula.json (#1433, #1429), as `loadEntry`
  // gives them for a folder load.
  const part = await attempt(
    themePartOf(
      { file: declared.file, written: declared.themeWritten, module: declared.themePath },
      propertyOf(loaded.right.exports, "__aulaTheme"),
    ),
  );
  if (part._tag === "Left") {
    return {
      _tag: "Left",
      left: part.left instanceof Problems ? part.left.diagnostics : [diagnosticOf(engine, part.left, at, host)],
    };
  }
  const { language, warningsAreErrors } = declared;
  const inputs = { rootTheme: part.right, language, warningsAreErrors, voice, notice: undefined };
  await using run = await Engine.videoRun(capabilities);
  const listed = runUserCode(() => Engine.resolveVideos(exported, inputs));
  if (listed._tag === "Left") return { _tag: "Left", left: [diagnosticOf(engine, listed.left, at, host)] };
  const tree = listed.right;
  return {
    _tag: "Right",
    right: {
      root: tree.kind,
      title: tree.title,
      description: tree.description,
      series: tree.series,
      videos: tree.videos,
    },
  };
}

/** A path of `aula.json` (`./video.ts`) as a path from the root of the tree (`video.ts`). */
const relative = (written: string): string => written.replace(/^\.\//, "");

/** Bundles `files` with `bundler` into a `WorkspaceBundle` from the entry module that its
 * `aula.json` names, and loads its projects on the engine (`load` imports the files of the
 * bundle), getting the engine (`getEngine`) in parallel
 * with bundling. A tree with no `aula.json` is `no-aula-json`. `engineLoaded` is called when the engine is
 * loaded, before the projects run. */
export async function loadVideos(
  capabilities: Capabilities<EngineCapability | TexCapability>,
  files: WorkspaceFiles,
  host: Host,
  load: (bundle: WorkspaceBundle) => Promise<LoadFile>,
  bundler: Bundler,
  voice: Engine.VideoInputs["voice"],
  engineLoaded?: (() => void) | null | undefined,
): Promise<Either<Diagnostic[], LoadedWorkspace>> {
  const root = await files.name();
  const text = await files.read("aula.json");
  if (text == null) return { _tag: "Left", left: [noAulaJson(root)] };
  const json = await attempt(Promise.resolve().then(() => JSON.parse(text) as unknown));
  const parsed =
    json._tag === "Right" ? Parsers.AulaJson.safeParse(json.right, { disallowExtraProperties: true }) : null;
  if (parsed?.success !== true) {
    const reason = parsed == null ? "invalid JSON" : printErrors(parsed.errors);
    const location = { file: "aula.json", line: 1, col: 0 };
    return { _tag: "Left", left: [error(`aula.json: ${reason}`, { code: "bad-aula-json", location })] };
  }
  const { entry, theme, language, warningsAreErrors } = parsed.data;
  const declared: DeclaredModules = {
    file: "aula.json",
    entryWritten: entry,
    themeWritten: theme,
    entryPath: relative(entry),
    themePath: isThemeSpecifier(theme) ? theme : relative(theme),
    language,
    warningsAreErrors: warningsAreErrors ?? false,
  };
  const [bundled] = await Promise.all([
    bundleWorkspace(bundler, declaredEntryTree(files, declared), root, ROOT_ENTRY),
    capabilities.getEngine().then(async (engine) => {
      await initText(engine, language);
      engineLoaded?.();
    }),
  ]);
  if (bundled._tag === "Left") return bundled;
  return loadBuiltVideos(capabilities, bundled.right.bundle, host, await load(bundled.right.bundle), voice);
}

/** The text of the first paragraph of `project`, or null when it has none (or its text does not
 * read). */
export function firstParagraph(project: Pick<LocalVideo, "script">): string | null | undefined {
  const script = project.script();
  if (script._tag === "Left") return null;
  for (const cue of script.right.script.flat()) if (cue.kind === "paragraph") return cue.text;
  return null;
}

/** The entry of `project` in the list of videos: its id, its title, the text of its first
 * paragraph, its count of chapters and its views. */
export const listedVideo = (project: LocalVideo): Video => ({
  id: project.id,
  title: project.title,
  description: firstParagraph(project),
  chapters: project.chapters - 1,
  views: viewsOf(project.page),
});

/** What the site of `workspace` lists (`Listing`), with the videos `projects` (the listed ones:
 * the drafts are out unless `--include-drafts`). A series with no listed video is not in it. */
export function siteListing(
  workspace: Pick<LoadedWorkspace, "root" | "title" | "description" | "series">,
  projects: readonly LocalVideo[],
): Listing {
  const series = workspace.series.flatMap((one): Series[] => {
    const videos = projects.filter((project) => project.series === one.id).map(listedVideo);
    return videos.length === 0 ? [] : [{ id: one.id, title: one.title, description: one.description, videos }];
  });
  return { root: workspace.root, title: workspace.title, description: workspace.description, series };
}

/** The fields of the theme of `project` that the player reads (`BuildState.theme`, #1158): the
 * build sends them when it loads the video, and the article has them in its data. */
export const playerTheme = (
  project: Pick<
    LocalVideo,
    "narrator" | "language" | "captions" | "pauses" | "mode" | "page" | "background" | "notice"
  >,
): PlayerTheme => ({
  narrator: project.narrator,
  language: project.language,
  captions: project.captions,
  pauses: project.pauses,
  mode: project.mode,
  page: project.page,
  background: project.background,
  notice: project.notice,
});

/** The projects a root lists after draft filtering. Drafts stay out unless `includeDrafts`. */
export function listedProjects<T extends { draft: boolean | null | undefined }>(
  projects: readonly T[],
  options: { includeDrafts?: boolean | null | undefined },
): T[] {
  if (options.includeDrafts) return [...projects];
  return projects.filter((project) => !project.draft);
}

/** One line when a draft video is left out without `--include-drafts`. `name` is its id. */
export function draftSkipMessage(name: string): string {
  return `skipping ${name} because it is a draft (pass --include-drafts to check it)`;
}

/** `video` with its chapters (`resolveChapters`); a Left has the error of an import or of a chapter
 * module. */
export async function loadedVideo(
  engine: EngineClient,
  video: Engine.LazyVideo,
  host: Host,
): Promise<Either<Diagnostic[], Engine.ResolvedVideo>> {
  const loaded = await importUserModule(() => Engine.resolveChapters(video));
  if (loaded._tag === "Left")
    return { _tag: "Left", left: [diagnosticOf(engine, loaded.left, placeOf(video, host).file, host)] };
  return loaded;
}

/** `video` with its chapters, run on the engine, on `host` (`localProject`); a Left has the error
 * of an import or of a chapter module. */
export async function loadProject(
  engine: EngineClient,
  video: Engine.LazyVideo,
  host: Host,
): Promise<Either<Diagnostic[], LocalVideo>> {
  const loaded = await loadedVideo(engine, video, host);
  return loaded._tag === "Left" ? loaded : { _tag: "Right", right: localProject(engine, loaded.right, host) };
}

/** One resolved video, run on the engine, on `host`. */
export function localProject(engine: EngineClient, definition: Engine.ResolvedVideo, host: Host): LocalVideo {
  const count = definition.chapters.length + 1;
  /** The run of each chapter that the engine reads, or the diagnostics of every chapter that it
   * cannot read. */
  const reads = (): Either<Diagnostic[], { value: ChapterText; diagnostics: Diagnostic[] }[]> => {
    const runs: { value: ChapterText; diagnostics: Diagnostic[] }[] = [];
    const failed: Diagnostic[] = [];
    for (const i of definition.chapters.keys()) {
      const { value, diagnostics } = Engine.readChapter(definition, i + 1, { host });
      if (value == null) failed.push(...diagnostics);
      else runs.push({ value, diagnostics });
    }
    return failed.length > 0 ? { _tag: "Left", left: failed } : { _tag: "Right", right: runs };
  };
  /** The one size and wrap of this video's slide text (#1349), computed on its first text
   * scene from all its paragraphs and kept for the rest. */
  let slideLayout: ReturnType<typeof slideTextFontSize> | undefined | null;
  return {
    id: definition.id,
    file: definedAt(definition, host).file,
    series: definition.series,
    title: definition.title,
    draft: definition.draft ?? false,
    music: definition.music,
    narrator: definition.recommended,
    voice: definition.theme.narration.narrator,
    language: definition.language,
    captions: definition.theme.captions,
    pauses: {
      paragraphPauseSeconds: definition.theme.narration.paragraphPauseSeconds,
      sentencePauseSeconds: definition.theme.narration.sentencePauseSeconds,
    },
    mode: definition.theme.mode,
    page: definition.theme.page,
    background: definition.theme.picture.background,
    notice: Engine.noticeText(definition.theme.picture.notice),
    chapters: count,
    titles: [definition.title, ...definition.chapters.map((c) => c.heading)],
    names: chapterNames(definition),
    texts: () => {
      const read = reads();
      return read._tag === "Left" ? read : { _tag: "Right", right: read.right.map((run) => run.value) };
    },
    script: (pauses) => {
      // A text that the narrator cannot read (`limit-narration-text`) stops the script here,
      // at its place: the narrator would fail on it with no place. The diagnostics are those of
      // every chapter that fails.
      const limits = Engine.checkTitle(definition, { host }).filter(isNarrationLimit);
      const read = reads();
      const over = [
        ...limits,
        ...(read._tag === "Left" ? read.left : read.right.flatMap((run) => run.diagnostics.filter(isNarrationLimit))),
      ];
      if (over.length > 0 || read._tag === "Left") return { _tag: "Left", left: over };
      const chapters = read.right.map((run) => run.value);
      const { theme } = definition;
      const narration = pauses == null ? theme.narration : { ...theme.narration, ...pauses };
      const script = narrationScript(
        engine,
        { titleParts: definition.titleParts, theme: { narration }, language: definition.language },
        chapters,
      );
      return { _tag: "Right", right: { script } };
    },
    walk: (index) => {
      Engine.checkChapter(definition, index, { host });
    },
    slideText: (text) =>
      withProjectFonts(definition, host, () => {
        if (slideLayout == null) {
          const read = reads();
          const paragraphs =
            read._tag === "Right" ? read.right.flatMap((run) => paragraphTexts(engine, run.value)) : [text];
          slideLayout = slideTextFontSize(paragraphs, definition.theme);
        }
        return slideTextScene(text, definition.theme, slideLayout.fontSize, slideLayout.chars);
      }),
    chapterPlaces: definition.chapters.flatMap((chapter, i) =>
      definition.unloaded.has(i + 1) ? [] : [placeOf(chapter, host)],
    ),
    unloaded: () =>
      new Map(
        [...definition.unloaded].map((index) => [index, Engine.readChapter(definition, index, { host }).diagnostics]),
      ),
    thumbnailModule: () => thumbnailModule(engine, definition, host),
    thumbnail: (module) => thumbnailScene(definition, module, host),
    render: (index, narration) => {
      const run = Engine.renderChapter(definition, index, { host, narration });
      if (!run.ok || run.value == null) return { _tag: "Left", left: run.diagnostics };
      const { scene, timeline, diagnostics } = run.value;
      return {
        _tag: "Right",
        right: {
          scene: new Uint8Array(scene),
          timeline,
          background: definition.theme.picture.background,
          warnings: diagnostics,
        },
      };
    },
  };
}

/** The video of a command that needs one (`preview`, `export`, `timeline`) from the
 * videos of the entry module `entry` (its path as shown), in order, with their drafts: `video` (`--video <id>`)
 * names it. A video alone needs no `--video`; a series does. A draft needs `includeDrafts`. */
export function oneVideo<T extends { id: string; draft: boolean | null | undefined }>(
  videos: readonly T[],
  options: {
    command: string;
    entry: string;
    series: boolean;
    video: string | undefined | null;
    includeDrafts: boolean;
  },
): T {
  const { command, entry, series, video, includeDrafts } = options;
  const listed = videos.filter((each) => includeDrafts || !each.draft);
  const ids = `the ids of the videos: ${listed.map((each) => each.id).join(", ") || "none"}`;
  if (video == null) {
    const [only] = videos;
    if (!series && only != null) {
      if (only.draft && !includeDrafts) {
        throw wrongArgument(`aula ${command}: ${only.id} is a draft`, "pass --include-drafts to run a draft");
      }
      return only;
    }
    throw wrongArgument(`aula ${command} needs one video: ${entry} is a series; give --video <id>`, ids);
  }
  const found = videos.find((each) => each.id === video);
  if (found == null) throw wrongArgument(`aula ${command}: ${entry} has no video ${video}`, ids);
  if (found.draft && !includeDrafts) {
    throw wrongArgument(`aula ${command}: ${video} is a draft`, "pass --include-drafts to run a draft");
  }
  return found;
}
