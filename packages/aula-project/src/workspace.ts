// The videos of a tree of files, as the web app runs them: the `index.ts` of its root, a video
// (`AulaVideo`) or a series (`AulaSeries`), in the order of `videos`. Each load bundles the
// modules afresh from the files (aula-project), imports the bundle with the caller's
// `ModulesLike`, and runs the chapters on the engine with the same functions as the CLI.

import { printErrors } from "@beff/client";

import * as Engine from "@beff/aula";
import {
  type Either,
  fault,
  chapterNames,
  definedAt,
  diagnosticOf,
  type Host,
  importUserModule,
  initG2p,
  loadEngine,
  propertyOf,
  runUserCode,
  error,
  type ChapterText,
  type Diagnostic,
  type Narration,
  type NarrationWait,
  type PlayedEmbed,
  narrationScript,
  type ScriptCue,
  Problems,
  wrongArgument,
} from "aula-engine";
import { withProjectFonts } from "@beff/aula";
import {
  type Bundle,
  type Bundler,
  bundleWorkspace,
  type ImportMap,
  INDEX,
  linkBundle,
  NOT_INDEX_HINT,
  notIndexMessage,
  type Tree,
  type WorkspaceBundle,
} from "./bundle.ts";

import {
  paragraphText,
  slideTextFontSize,
  slideTextScene,
  viewsOf,
  type Pauses,
  type PlayerTheme,
  type Video,
} from "aula-site";
import { Parsers } from "./parsers.ts";
import { attempt } from "./pool.ts";

/** True for the error of a title, heading or paragraph that is longer than the narrator reads at
 * one time. */
const isNarrationLimit = (d: Diagnostic): boolean => d.code === "limit-narration-text";
/** The files of a workspace: a tree, and its name (the opened zip or folder). */
export interface WorkspaceFiles extends Tree {
  name(): Promise<string>;
}

/** Loads a bundle as a module: its exports, and the URL its stack frames carry (the caller maps
 * them back through the bundle's source map). */
export interface ModulesLike {
  load(bundle: Pick<Bundle, "code" | "map">): Promise<{ url: string; exports: unknown }>;
}

/** One project of the workspace, as the engine runs it. */
export interface LocalVideo {
  /** The id of the video (`AulaVideo({ id })`): its URL. */
  id: string;
  /** The file of its `AulaVideo` call, as the host names it (in a workspace: its path from the
   * root, such as `01-intro/index.ts`). `aula web` finds the video of a changed file with it. */
  file: string;
  /** The nested series that hold it, from the root down: the headings of its sections. */
  sections: readonly Engine.SeriesSection[];
  title: string;
  /** True when `AulaVideo({ draft: true })`: a WIP project. Listings omit it unless
   * `--include-drafts`. */
  draft: boolean;
  /** The music of `AulaVideo({ music })`: false, or the seed of its bed. */
  music: Engine.Music;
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
    | ((pauses?: Pauses | null | undefined) => Promise<Either<Diagnostic[], ScriptCue[]>[]>)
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
   * pauses of the theme by default): the cues of each chapter (the title card first), or the
   * diagnostics of a chapter that fails. A failed chapter has no cues. */
  script(pauses?: Pauses | null | undefined): Either<Diagnostic[], ScriptCue[]>[];
  /** The text of each chapter (chapter 1 first): its heading and its paragraphs, with their notes,
   * or the diagnostics of a chapter that fails. */
  texts(): Either<Diagnostic[], ChapterText>[];
  /** Chapter `index` drawn against its narration; a Left has the diagnostics. */
  render(index: number, narration: Narration): Either<Diagnostic[], DrawnChapter>;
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
  /** The number of frames of the scene. */
  frames: number;
  /** The frame where each move starts, in timeline order (`ChapterRun.moves`). */
  moves: readonly number[];
  /** The narration on the clock of the picture, after its waits (`ChapterRun.narration`). */
  narration: Narration;
  /** The waits of the narration, while a move that is longer than its say ends: the audio
   * gets them (`withWaits`). */
  waits: NarrationWait[];
  /** The clips of its `embed` items that play, in order. */
  embeds: PlayedEmbed[];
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

/** The videos of a workspace, in the order of its series, and its title: the title of the root
 * series, or of the video. */
export interface LoadedWorkspace {
  title: string;
  projects: LocalVideo[];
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
}

/** The declared modules of a bundled module's exports (`__aulaJson`), or undefined when the
 * bundle has none (built without an `aula.json`). A bundle may be prebuilt or served, so a
 * record that is there but does not parse throws naming `__aulaJson` and each failure: a
 * missing field is never read as another value or another language. */
export function declaredModulesOf(exports: unknown): DeclaredModules | undefined | null {
  const value: unknown = propertyOf(exports, "__aulaJson");
  if (value == null) return undefined;
  const parsed = Parsers.BundledAulaJson.safeParse(value);
  if (!parsed.success) {
    return fault(`the bundle's __aulaJson does not have its format: ${printErrors(parsed.errors)}`, "report it");
  }
  const { entry, theme, ...rest } = parsed.data;
  return { ...rest, entryWritten: entry, themeWritten: theme };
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

/** Loads the projects of an already-built `WorkspaceBundle` without touching any bundler. Links
 * the canonical external specifiers to `player`, imports the module through `modules`, and runs
 * the projects on the engine, each resolved for the voice of the run `voice` (the viewer's pick,
 * #1461). `engineLoaded` is called once the engine WebAssembly is ready. */
export async function loadBuiltVideos(
  bundled: WorkspaceBundle,
  host: Host,
  modules: ModulesLike,
  player: ImportMap,
  voice: Engine.VideoInputs["voice"],
  engineLoaded?: (() => void) | null | undefined,
): Promise<Either<Diagnostic[], LoadedWorkspace>> {
  await loadEngine();
  await initG2p();
  engineLoaded?.();
  const code = linkBundle(bundled.code, player);
  const loaded = await importUserModule(() => modules.load({ code, map: bundled.map }));
  if (loaded._tag === "Left") return { _tag: "Left", left: [diagnosticOf(loaded.left, INDEX, host)] };
  const exported = propertyOf(loaded.right.exports, "default");
  const declared = declaredModulesOf(loaded.right.exports);
  if (!Engine.isAulaVideo(exported) && !Engine.isAulaSeries(exported)) {
    return {
      _tag: "Left",
      left: [
        declared == null
          ? error(notIndexMessage(INDEX), {
              code: "not-index",
              location: { file: INDEX, line: 1, col: 0 },
              hint: NOT_INDEX_HINT,
            })
          : error(
              `the default export of ${declared.entryPath} is not an AulaVideo or an AulaSeries, as ${declared.file} declares it as entry`,
              {
                code: "not-entry",
                location: { file: declared.entryPath, line: 1, col: 0 },
                hint: NOT_INDEX_HINT,
              },
            ),
      ],
    };
  }
  // The theme part and the language of the root's aula.json, when the bundle was built with one
  // (#1433, #1429), as `loadIndex` gives them for a folder load; English with no root theme
  // otherwise.
  let rootTheme: Engine.ThemePart = {};
  const themeExport: unknown = propertyOf(loaded.right.exports, "__aulaTheme");
  if (declared != null && themeExport != null) {
    const part = await attempt(
      themePartOf({ file: declared.file, written: declared.themeWritten, module: declared.themePath }, themeExport),
    );
    if (part._tag === "Left") {
      return {
        _tag: "Left",
        left: part.left instanceof Problems ? part.left.diagnostics : [diagnosticOf(part.left, INDEX, host)],
      };
    }
    rootTheme = part.right;
  }
  const language = declared == null ? Engine.DEFAULT_NARRATION_LANGUAGE : declared.language;
  const inputs = { rootTheme, language, voice, notice: undefined };
  const listed = runUserCode(() => Engine.resolveVideos(exported, inputs));
  if (listed._tag === "Left") return { _tag: "Left", left: [diagnosticOf(listed.left, INDEX, host)] };
  const tree = listed.right;
  const projects = tree.videos.map((video) => localProject(video, host));
  return { _tag: "Right", right: { title: tree.title, projects } };
}

/** Bundles `files` with `bundler` into a `WorkspaceBundle` and loads its projects on the engine,
 * running `loadEngine` in parallel with bundling. `engineLoaded` is called when the engine is
 * loaded, before the projects run. */
export async function loadVideos(
  files: WorkspaceFiles,
  host: Host,
  modules: ModulesLike,
  bundler: Bundler,
  player: ImportMap,
  voice: Engine.VideoInputs["voice"],
  engineLoaded?: (() => void) | null | undefined,
): Promise<Either<Diagnostic[], LoadedWorkspace>> {
  const root = await files.name();
  const [bundled] = await Promise.all([
    bundleWorkspace(bundler, files, root, INDEX),
    loadEngine().then(async () => {
      await initG2p();
      engineLoaded?.();
    }),
  ]);
  if (bundled._tag === "Left") return bundled;
  return loadBuiltVideos(bundled.right.bundle, host, modules, player, voice);
}

/** The entry of `project` in the list of videos: its id, its title, its sections and its views. */
export const listedVideo = ({ id, title, sections, page }: LocalVideo): Video => ({
  id,
  title,
  sections: [...sections],
  views: viewsOf(page),
});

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
export function listedProjects(
  projects: readonly LocalVideo[],
  options: { includeDrafts?: boolean | null | undefined },
): LocalVideo[] {
  if (options.includeDrafts) return [...projects];
  return projects.filter((project) => !project.draft);
}

/** One line when a draft video is left out without `--include-drafts`. `name` is its id. */
export function draftSkipMessage(name: string): string {
  return `skipping ${name} because it is a draft (pass --include-drafts to check it)`;
}

/** The value of each chapter of `chapters`, or the diagnostics of every chapter that fails. */
export function everyChapter<T>(chapters: readonly Either<Diagnostic[], T>[]): Either<Diagnostic[], T[]> {
  const failed = chapters.flatMap((chapter) => (chapter._tag === "Left" ? chapter.left : []));
  if (failed.length > 0) return { _tag: "Left", left: failed };
  return { _tag: "Right", right: chapters.flatMap((chapter) => (chapter._tag === "Right" ? [chapter.right] : [])) };
}

/** The text of a chapter that fails: the narration script takes a text for each chapter, so each
 * chapter keeps its index. */
const NO_TEXT: ChapterText = {
  heading: "",
  headingSpoken: "",
  headingPlain: [],
  headingReaders: [],
  metaphor: "",
  paragraphs: [],
};

/** One resolved video, run on the engine, on `host`. */
export function localProject(definition: Engine.ResolvedVideo, host: Host): LocalVideo {
  const count = definition.chapters.length + 1;
  /** The run of each chapter that the engine reads, or its diagnostics when it fails. */
  const reads = (): Either<Diagnostic[], { value: ChapterText; diagnostics: Diagnostic[] }>[] =>
    [...definition.chapters.keys()].map((i) => {
      const { value, diagnostics } = Engine.readChapter(definition, i + 1, { host });
      return value == null ? { _tag: "Left", left: diagnostics } : { _tag: "Right", right: { value, diagnostics } };
    });
  /** The one size and wrap of this video's slide text (#1349), computed on its first text
   * scene from all its paragraphs and kept for the rest. */
  let slideLayout: ReturnType<typeof slideTextFontSize> | undefined | null;
  return {
    id: definition.id,
    file: definedAt(definition, host).file,
    sections: definition.sections,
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
    texts: () => reads().map((read) => (read._tag === "Left" ? read : { _tag: "Right", right: read.right.value })),
    script: (pauses) => {
      // A text that the narrator cannot read (`limit-narration-text`) fails its chapter here, at
      // its place: the narrator would fail on it with no place.
      const limits = Engine.checkTitle(definition, { host }).filter(isNarrationLimit);
      const read = reads().map((run): Either<Diagnostic[], ChapterText> => {
        if (run._tag === "Left") return run;
        const over = run.right.diagnostics.filter(isNarrationLimit);
        return over.length > 0 ? { _tag: "Left", left: over } : { _tag: "Right", right: run.right.value };
      });
      const { theme } = definition;
      const narration = pauses == null ? theme.narration : { ...theme.narration, ...pauses };
      const script = narrationScript(
        { titleParts: definition.titleParts, theme: { narration }, language: definition.language },
        read.map((run) => (run._tag === "Right" ? run.right : NO_TEXT)),
      );
      const failed: (Diagnostic[] | undefined | null)[] = [limits.length > 0 ? limits : undefined];
      for (const run of read) failed.push(run._tag === "Left" ? run.left : undefined);
      return script.map((cues, index): Either<Diagnostic[], ScriptCue[]> => {
        const diagnostics = failed[index];
        return diagnostics == null ? { _tag: "Right", right: cues } : { _tag: "Left", left: diagnostics };
      });
    },
    walk: (index) => {
      Engine.checkChapter(definition, index, { host });
    },
    slideText: (text) =>
      withProjectFonts(definition, host, () => {
        if (slideLayout == null) {
          const paragraphs = reads().flatMap((run) =>
            run._tag === "Right" ? run.right.value.paragraphs.map(paragraphText) : [],
          );
          slideLayout = slideTextFontSize(paragraphs, definition.theme);
        }
        return slideTextScene(text, definition.theme, slideLayout.fontSize, slideLayout.chars);
      }),
    render: (index, narration) => {
      const run = Engine.renderChapter(definition, index, { host, narration });
      if (!run.ok || run.value == null) return { _tag: "Left", left: run.diagnostics };
      const { scene, frames, moves, narration: timed, waits, embeds, diagnostics } = run.value;
      return {
        _tag: "Right",
        right: {
          scene: new Uint8Array(scene),
          frames,
          moves,
          narration: timed,
          waits,
          embeds,
          background: definition.theme.picture.background,
          warnings: diagnostics,
        },
      };
    },
  };
}

/** The video of a command that needs one (`preview`, `export`, `timeline`) from the
 * videos of the `index.ts` of `folder`, in order, with their drafts: `video` (`--video <id>`)
 * names it. A video alone needs no `--video`; a series does. A draft needs `includeDrafts`. */
export function oneVideo<T extends { id: string; draft: boolean | null | undefined }>(
  videos: readonly T[],
  options: {
    command: string;
    folder: string;
    series: boolean;
    video: string | undefined | null;
    includeDrafts: boolean;
  },
): T {
  const { command, folder, series, video, includeDrafts } = options;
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
    throw wrongArgument(`aula ${command} needs one video: ${folder}/${INDEX} is a series; give --video <id>`, ids);
  }
  const found = videos.find((each) => each.id === video);
  if (found == null) throw wrongArgument(`aula ${command}: ${folder}/${INDEX} has no video ${video}`, ids);
  if (found.draft && !includeDrafts) {
    throw wrongArgument(`aula ${command}: ${video} is a draft`, "pass --include-drafts to run a draft");
  }
  return found;
}
