// The projects of a tree of files, as the web app runs them, in the order of the playlist
// (`projectModules`): its `index.ts` (a project folder or a project zip), or the `index.ts` of
// each subfolder and of each section. Each load bundles the project modules
// afresh from the files (@beff/aula-bundle), imports the bundle with the caller's `ModulesLike`,
// and runs the chapters on the engine with the same functions as the CLI.

import * as Engine from "@beff/aula-core";
import type { Either } from "@beff/aula-core/errors";
import { diagnosticOf, type Host, importUserModule, initG2p, loadEngine } from "@beff/aula-core/run";
import {
  type ChapterText,
  type Diagnostic,
  type Narration,
  type NarrationWait,
  type PlayedEmbed,
  narrationScript,
  type ScriptCue,
} from "@beff/aula-core/text";
import {
  type Bundle,
  type Bundler,
  bundleWorkspace,
  type ImportMap,
  linkBundle,
  LIST_MODULE,
  type Tree,
  type WorkspaceBundle,
} from "@beff/aula-bundle";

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
export interface LocalProject {
  /** The name of the project folder without its order prefix: the subfolder, or the opened
   * folder or zip for a project at the root. */
  name: string;
  /** Its folder, as a path from the workspace root ("" for a project at the root): the owner
   * root of its files. A path of a file starts at the file that gives it (`resolveAsset`). */
  folder: string;
  /** The heading of its section, when it is in one. */
  section?: string;
  title: string;
  /** True when `defineProject({ draft: true })`: a WIP project. Listings omit it unless
   * `--include-drafts`. */
  draft: boolean;
  /** The music of `defineProject({ music })`: false, or the seed of its bed. */
  music: Engine.Music;
  /** The voice of `defineProject({ recommendedNarrator })`: the voice of a run that gives none. */
  recommendedNarrator: Engine.Voice;
  /** Chapter count, the title card included. */
  chapters: number;
  /** The title of each chapter: the project title (the title card), then each heading. */
  titles: string[];
  /** `script` after it reads the files that the texts of the chapters ask for (the clips of the
   * `embed` rows, in the web build), which the engine cannot read at once. It runs `script` once
   * when no file is missing. A host with synchronous files has none: the build calls `script`. */
  readScript?(): Promise<Either<Diagnostic[], { script: ScriptCue[][] }>>;
  /** Reads the files that the moves of chapter `index` ask for (the pictures of `m.Image`: a move
   * makes them, and `script` runs no move), before `render` draws it. `walk` finds them. A host
   * with synchronous files has none. */
  readChapter?(index: number): Promise<void>;
  /** Runs the moves of chapter `index` with no clock and no frames, so that the host sees the files
   * that they ask for. `readChapter` calls it. */
  walk?(index: number): void;
  /** The narration script of the engine, from the chapters' texts; a Left has the
   * diagnostics. */
  script(): Either<Diagnostic[], { script: ScriptCue[][] }>;
  /** Chapter `index` drawn against its narration; a Left has the diagnostics. */
  render(index: number, narration: Narration): Either<Diagnostic[], DrawnChapter>;
  /** The waits of chapter `index` on its narration, from the engine's pass with no frames (the
   * pass of `aula check` and `aula timeline`): the same waits as `render`, with no scene. A Left
   * has the diagnostics. */
  measure(index: number, narration: Narration): Either<Diagnostic[], NarrationWait[]>;
}

/** A chapter drawn against its narration. */
interface DrawnChapter {
  /** The bytes of the scene. */
  scene: Uint8Array<ArrayBuffer>;
  /** The waits of the narration, while a move that is longer than its say ends: the audio
   * gets them (`withWaits`). */
  waits: NarrationWait[];
  /** The clips of its `embed` rows that play, in order. */
  embeds: PlayedEmbed[];
  /** The background of its theme: the clips of its `embed` rows sit on it. */
  background: string;
  /** A warning at each move that the narration waits for 1 second or more. */
  warnings: Diagnostic[];
}

/** The package folder in `node_modules` of a path from the root of a tree, or undefined. */
const installedRoot = (file: string): string | undefined =>
  /^(.*(?:^|\/)node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1];

/** The name of a frame's file in a workspace: its path from the root, or undefined for a URL. */
const workspaceName = (file: string): string | undefined => (/^[a-z][a-z0-9+.-]*:/.test(file) ? undefined : file);

/** The host of a workspace whose code runs from bundles: `frames` maps the bundles' frames back to
 * the workspace's files (paths from its root), and a frame in any other script (a URL) is glue.
 * The owner root of a file in `node_modules` is the folder of its package; any other file is in
 * the root of the tree (a file of the project has its project folder: `resolveAsset`). `media`
 * reads a file by its path from the root of the tree. There are no other files to look at, so
 * each path is taken as a file. */
export const workspaceHost = (frames: Host["frames"], media?: Host["media"]): Host => {
  const name = workspaceName;
  return {
    frames,
    name,
    owner: (file) => (name(file) === undefined ? undefined : { root: installedRoot(file) ?? "", file }),
    exists: () => true,
    ...(media ? { media } : {}),
  };
};

const propertyOf = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/** Loads the projects of an already-built `WorkspaceBundle` without touching any bundler. Links
 * the canonical external specifiers to `player`, imports the module through `modules`, and runs
 * the projects on the engine. `engineLoaded` is called once the engine WebAssembly is ready. */
export async function loadBuiltProjects(
  bundled: WorkspaceBundle,
  host: Host,
  modules: ModulesLike,
  player: ImportMap,
  engineLoaded?: () => void,
): Promise<Either<Diagnostic[], LocalProject[]>> {
  await loadEngine();
  await initG2p();
  engineLoaded?.();
  const code = linkBundle(bundled.code, player);
  const loaded = await importUserModule(() => modules.load({ code, map: bundled.map }));
  if (loaded._tag === "Left") return { _tag: "Left", left: [diagnosticOf(loaded.left, LIST_MODULE, host)] };
  const exported = propertyOf(loaded.right.exports, "default");
  if (!Array.isArray(exported)) throw new Error(`${LIST_MODULE} has no list of projects`);
  const out = exported.map((definition: unknown, i) => {
    const project = bundled.projects[i];
    if (!Engine.isProjectDefinition(definition)) {
      throw new Error(
        `the default export of ${project?.module ?? ""} is not made by defineProject: write \`export default defineProject({ music: false, title, theme, chapters: [ … ] })\``,
      );
    }
    return localProject(
      project?.name ?? "",
      folderOfModule(project?.module ?? "index.ts"),
      project?.section,
      definition,
      host,
    );
  });
  return { _tag: "Right", right: out };
}

/** Bundles `files` with `bundler` into a `WorkspaceBundle` and loads its projects on the engine,
 * running `loadEngine` in parallel with bundling. `engineLoaded` is called when the engine is
 * loaded, before the projects run. */
export async function loadProjects(
  files: WorkspaceFiles,
  host: Host,
  modules: ModulesLike,
  bundler: Bundler,
  player: ImportMap,
  engineLoaded?: () => void,
): Promise<Either<Diagnostic[], LocalProject[]>> {
  const root = await files.name();
  const [bundled] = await Promise.all([
    bundleWorkspace(bundler, files, root),
    loadEngine().then(async () => {
      await initG2p();
      engineLoaded?.();
    }),
  ]);
  if (bundled._tag === "Left") return bundled;
  return loadBuiltProjects(bundled.right.bundle, host, modules, player);
}

/** The folder of a project module (a path from the root of the workspace): "" for `index.ts`. */
const folderOfModule = (module: string): string => module.slice(0, Math.max(0, module.lastIndexOf("/")));

/** The projects a root lists after draft filtering. Drafts stay out unless `includeDrafts`. */
export function listedProjects(
  projects: readonly LocalProject[],
  options: { includeDrafts?: boolean } = {},
): LocalProject[] {
  if (options.includeDrafts) return [...projects];
  return projects.filter((project) => !project.draft);
}

/** One line when a draft project is left out without `--include-drafts`. `folder` is the project
 * folder from the workspace root (or the root folder's name when the project is at the root). */
export function draftSkipMessage(folder: string): string {
  return `skipping ${folder} because it is a draft (pass --include-drafts to check it)`;
}

/** One project, run on the engine, on `host`: its files are at `folder` of the workspace. */
export function localProject(
  name: string,
  folder: string,
  section: string | undefined,
  definition: Engine.ProjectDefinition,
  host: Host,
): LocalProject {
  const count = definition.chapters.length + 1;
  return {
    name,
    folder,
    ...(section === undefined ? {} : { section }),
    title: definition.title,
    draft: definition.draft,
    music: definition.music,
    recommendedNarrator: definition.recommendedNarrator,
    chapters: count,
    titles: [definition.title, ...definition.chapters.map((c) => c.heading)],
    script: () => {
      // A text that the narrator cannot read (`limit-narration-text`) stops the script here,
      // at its place: the narrator would fail on it with no place.
      const limits = Engine.checkTitle(definition, { host }).filter(isNarrationLimit);
      if (limits.length > 0) return { _tag: "Left", left: limits };
      const chapters: ChapterText[] = [];
      for (const i of definition.chapters.keys()) {
        const run = Engine.readChapter(definition, i + 1, { host });
        if (run.value === undefined) return { _tag: "Left", left: run.diagnostics };
        const over = run.diagnostics.filter(isNarrationLimit);
        if (over.length > 0) return { _tag: "Left", left: over };
        chapters.push(run.value);
      }
      const script = narrationScript(definition, chapters);
      return { _tag: "Right", right: { script } };
    },
    walk: (index) => {
      Engine.checkChapter(definition, index, { host });
    },
    render: (index, narration) => {
      const run = Engine.renderChapter(definition, index, { host, narration });
      if (!run.ok || run.value === undefined) return { _tag: "Left", left: run.diagnostics };
      const { scene, waits, embeds, diagnostics } = run.value;
      return {
        _tag: "Right",
        right: {
          scene: new Uint8Array(scene),
          waits,
          embeds,
          background: (definition.theme ?? Engine.m.theme).background,
          warnings: diagnostics,
        },
      };
    },
    measure: (index, narration) => {
      const run = Engine.renderChapter(definition, index, { host, narration, lint: true });
      if (!run.ok || run.value === undefined) return { _tag: "Left", left: run.diagnostics };
      return { _tag: "Right", right: run.value.waits };
    },
  };
}
