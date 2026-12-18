// Load the videos of a workspace the same way `aula site` and `aula web` do: from an already-built
// `WorkspaceBundle` of the entry module that its `aula.json` names, with
// `@beff/aula-method` stubbed so chapter checks never run.
// The host reads the files of the folder, so the text of a chapter reads as in `aula check` (the
// article of a video, #1261, and the first paragraph of its page).
// One resolver turns a root folder into the list of videos; draft filtering is shared.

import type { LogCapability } from "aula-engine/capability";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";

import {
  bundleWorkspace,
  type ImportMap,
  partFindings,
  declaredEntryTree,
  noAulaJson,
  ROOT_ENTRY,
  SOURCE_PREFIX,
  type WorkspaceBundle,
  listedProjects,
  loadBuiltVideos,
  type LoadedWorkspace,
  loadProject,
  type LocalVideo,
  workspaceHost,
} from "aula-project";
import { type DeclaredRoot, getDeclaredRootMemoized, writtenBundle } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import { bundleFrames, getSourceMapsMemoized } from "aula-video";
import {
  type Diagnostic,
  type Either,
  fault,
  Lazy,
  Problems,
  type Host,
  type MediaSource,
  type TexCapability,
  planned,
  type AssetsCapability,
  type RunStorageCapability,
  getEngineMemoized,
  getG2pMemoized,
} from "aula-engine";

import { recommendedVoice, videoRun } from "@beff/aula";

import { getBundlerMemoized, nodeTree } from "./bundler.ts";

import { tempFolder } from "./temp.ts";

/** The rules that `@beff/aula-method` exports, by name (`packages/dev-scripts/test/method-stub.test.ts`
 * keeps the list equal to the package's).
 * @public */
export const METHOD_RULES: readonly string[] = [
  "captionOverlap",
  "embedNoSentence",
  "fastChapter",
  "heldPictureSays",
  "heldPictureSpeech",
  "layoutArrow",
  "layoutBrief",
  "layoutContrast",
  "layoutFrame",
  "layoutGlyph",
  "layoutOverlap",
  "layoutShape",
  "layoutTiny",
  "longParagraph",
  "methodMissingSource",
  "methodNoMechanism",
  "musicSameBed",
  "musicSameSeed",
  "narrationWaits",
  "noMetaphor",
  "noticeOverlap",
  "paragraphNoMove",
  "pictureTooLarge",
  "sharedObjectPlay",
  "slowMove",
  "sparsePictures",
  "textBrief",
];

/** Stub for `@beff/aula-method`, with the engine at the URL `aula`: its `paragraph` is a core
 * paragraph with no notes, each rule is a rule with no hook (`rules` is empty, and `method()`
 * gives an empty part, so the core theme gives the values), so the text of a chapter reads and
 * no rule runs. Keeping it external avoids importing the userspace `@beff/aula-method` package
 * from the CLI.
 * The stub keeps the method's lead (0.1 s, `LEAD` in `@beff/aula-method`): the clocks computed
 * here (the timeline, the article still frames) must be the clocks of the player and of the
 * article script, which run the real method paragraph — without the lead, every move of a method
 * paragraph would start here on its word and in the browser 0.1 s before it, and a still frame
 * computed here as the last frame before the next move would land inside that move there. */
const methodStub = (aula: string): string =>
  [
    `import { paragraph as coreParagraph } from ${JSON.stringify(aula)};`,
    "export const paragraph = () => () => coreParagraph({}, { lead: 0.1 });",
    "export const rules = [];",
    "export const method = () => ({});",
    ...METHOD_RULES.map(
      (name) => `export const ${name} = { id: ${JSON.stringify(name)}, options: {}, create: () => ({}) };`,
    ),
    "",
  ].join("\n");

/** The videos of `root` as `aula site` and `aula web` load them: the bundle of its entry module,
 * the bundle's files written to a scratch folder and imported. */
interface BuiltRoot {
  declared: DeclaredRoot;
  bundle: WorkspaceBundle;
  inputs: string[];
  workspace: LoadedWorkspace;
  /** The ids of the listed videos, in order. */
  ids: readonly string[];
  /** The listed video `id` with its chapters (`loadProject`): a keyed lazy (ADR 17), so a video's
   * chapters load once, and only when a step needs them. `Left` with its diagnostics when it does
   * not load. Throws the errors of its chapter modules. */
  project(id: string): Promise<Either<Diagnostic[], LocalVideo>>;
  host: Host;
}

/** Runs `use` on the videos of an already-built `WorkspaceBundle` while its files are there. */
async function withWorkspace<T>(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>,
  workspaceBundle: WorkspaceBundle,
  media: Host["media"],
  includeDrafts: boolean,
  use: (loaded: Pick<BuiltRoot, "workspace" | "ids" | "project" | "host">) => Promise<Either<Diagnostic[], T>>,
): Promise<Either<Diagnostic[], T>> {
  await using scratch = await tempFolder(capabilities, path.join(os.tmpdir(), "aula-workspace-"));
  // The videos of this bundle: they close with it.
  await using lazies = Lazy.scope();
  // Prefer the CLI's bundled public entry (published CLI has no `@beff/aula` dependency);
  // fall back to resolving the workspace package when running from sources.
  const bundledAula = path.join(path.dirname(fileURLToPath(import.meta.url)), "aula.js");
  const aula = existsSync(bundledAula) ? pathToFileURL(bundledAula).href : import.meta.resolve("@beff/aula");
  const method = path.join(scratch.path, "aula-method.mjs");
  await capabilities.fs.writeFile(method, methodStub(aula));
  const player: ImportMap = { "@beff/aula": aula, "@beff/aula-method": pathToFileURL(method).href };
  // The files of the bundle, each with the URLs of the provided packages. Their frames map back to
  // the files of the tree through their source maps, as in the app.
  const modules = await writtenBundle(
    capabilities,
    path.join(scratch.path, "bundle"),
    workspaceBundle.files,
    player,
    (url) => import(url),
    (at, map) => {
      getSourceMapsMemoized(capabilities).add(pathToFileURL(at).href, map, SOURCE_PREFIX);
      getSourceMapsMemoized(capabilities).add(at, map, SOURCE_PREFIX);
    },
  );
  // The site lists the first paragraph of each video: its words need the G2P.
  const engine = await getG2pMemoized(capabilities);
  const host = workspaceHost(await bundleFrames(capabilities, getSourceMapsMemoized(capabilities).original), media);
  // `web` and `site` list and render each video for the voice that it recommends: the viewer's
  // pick resolves again in the browser (#1461).
  const loaded = await loadBuiltVideos(capabilities, workspaceBundle, host, modules, recommendedVoice);
  if (loaded._tag === "Left") return loaded;
  const listed = listedProjects(loaded.right.videos, { includeDrafts });
  const project = lazies.keyed(async (id: string): Promise<Either<Diagnostic[], LocalVideo>> => {
    const opened = await loadProject(
      engine,
      listed.find((video) => video.id === id) ?? fault(`no listed video ${id}`),
      host,
    );
    return opened;
  });
  return await use({ workspace: loaded.right, ids: listed.map((video) => video.id), project, host });
}

/** Runs `use` on the bundle of the entry module of `root` and its videos, while the files of the
 * bundle are there. Gives `Left` with `no-aula-json` when the root has no `aula.json`, `bad-entry`
 * naming its `aula.json` when a declared entry or theme module does not exist, and the errors of
 * the bundle. */
async function withRoot<T>(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>,
  root: string,
  includeDrafts: boolean,
  use: (built: BuiltRoot) => Promise<Either<Diagnostic[], T>>,
): Promise<Either<Diagnostic[], T>> {
  const declared = await getDeclaredRootMemoized(capabilities, root, root);
  if (declared == null) return { _tag: "Left", left: [noAulaJson(root)] };
  const engine = await getEngineMemoized(capabilities);
  const rel = (at: string): string => path.relative(root, at).split(path.sep).join("/");
  const named = (at: string): string => path.relative(root, at) || at;
  const missing = (kind: "entry" | "theme"): Problems => {
    const written = kind === "entry" ? declared.entryWritten : declared.themeWritten;
    const module = kind === "entry" ? declared.entry : declared.theme;
    const shownModule = kind === "theme" && declared.themeSpecifier != null ? undefined : named(module);
    return new Problems([engine.site.missingModule(named(declared.file), kind, written, shownModule)]);
  };
  if (!capabilities.fs.existsSync(declared.entry))
    return { _tag: "Left", left: missing("entry").diagnostics };
  if (!capabilities.fs.existsSync(declared.theme))
    return { _tag: "Left", left: missing("theme").diagnostics };
  const tree = nodeTree(capabilities, root);
  const modules = {
    file: "aula.json",
    entryWritten: declared.entryWritten,
    themeWritten: declared.themeWritten,
    entryPath: rel(declared.entry),
    themePath: declared.themeSpecifier ?? rel(declared.theme),
    themeIsPackage: declared.themeSpecifier != null,
    language: declared.language,
    warningsAreErrors: declared.warningsAreErrors,
  };
  const bundled = await bundleWorkspace(
    getBundlerMemoized(capabilities),
    declaredEntryTree(tree, modules),
    path.basename(root),
    ROOT_ENTRY,
  );
  if (bundled._tag === "Left") return bundled;
  const { inputs } = bundled.right;
  const bundle = includeDrafts ? { ...bundled.right.bundle, includeDrafts: true } : bundled.right.bundle;
  // The files of the folder, by their paths in the bundle: a file of a package out of the folder
  // is where the tree finds the package.
  const media = (file: string): MediaSource | undefined | null => {
    const at = tree.diskPath(file);
    if (!capabilities.fs.existsSync(at) || !capabilities.fs.statSync(at).isFile()) return undefined;
    return { size: capabilities.fs.statSync(at).size, read: () => new Uint8Array(capabilities.fs.readFileSync(at)) };
  };
  return await withWorkspace(capabilities, bundle, media, includeDrafts, (loaded) =>
    use({ declared, bundle, inputs, ...loaded }),
  );
}

/** The findings of the lazy parts of the listed videos `ids` of `root`, by id (ADR 16): the
 * `chapter-static-import` errors of the bundle of the root (`partFindings`), the error of each
 * chapter whose module does not load from the bundle but loads in Node (`unloadedInNode` gives the
 * chapters that do not load in Node: their error is Node's), the error of a thumbnail module that
 * does not load, and with `thumbnails` the errors of each thumbnail, drawn here (`aula check`,
 * ADR 10). It loads the chapters of `ids` only. */
export async function rootPartFindings(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>,
  root: string,
  includeDrafts: boolean,
  ids: readonly string[],
  thumbnails: boolean,
  unloadedInNode: (id: string) => Promise<ReadonlySet<number>>,
): Promise<Map<string, Diagnostic[]>> {
  const found = await withRoot(
    capabilities,
    root,
    includeDrafts,
    async (built): Promise<Either<Diagnostic[], Map<string, Diagnostic[]>>> => {
      const projects = await Promise.all(
        ids
          .filter((id) => built.ids.includes(id))
          .map(async (id) => {
            const project = await built.project(id);
            if (project._tag === "Left") throw new Problems(project.left);
            return project.right;
          }),
      );
      const partFindingsOf = await partFindings(capabilities, built.bundle, projects);
      const drawn = await Promise.all(
        projects.map(async (project): Promise<[string, Diagnostic[]]> => {
          const node = await unloadedInNode(project.id);
          await using run = await videoRun(capabilities);
          const chapters = [...project.unloaded()].flatMap(([index, errors]) => (node.has(index) ? [] : errors));
          const parts = [...chapters, ...(partFindingsOf.get(project.id) ?? [])];
          const module = await project.thumbnailModule();
          if (module._tag === "Left") return [project.id, [...module.left, ...parts]];
          if (!thumbnails) return [project.id, parts];
          const scene = project.thumbnail(module.right);
          return [project.id, [...(scene._tag === "Left" ? scene.left : []), ...parts]];
        }),
      );
      return { _tag: "Right", right: new Map(drawn) };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
}

/** The videos of a root and what it gives the site, after `resolveRootProjects`. */
interface ResolvedRoot {
  root: LoadedWorkspace["root"];
  /** The `language` of the root's `aula.json`. */
  language: NarrationLanguage;
  title: string;
  description: LoadedWorkspace["description"];
  series: LoadedWorkspace["series"];
  projects: LocalVideo[];
  bundle: WorkspaceBundle;
  inputs: string[];
  /** `bundle.voices` of the root's aula.json: `"all"`, or the voices that `--copy-assets`
   * bundles besides the aula voice. */
  bundled: "all" | readonly string[];
}

/** The videos of the entry module of `root` after draft filtering, with their chapters: one shared
 * path for web and site. Prints a skip line for each draft left out. `Left` with the diagnostics of
 * a root that does not load, and the `chapter-static-import` errors (ADR 16). An empty `projects`
 * with skip lines means every video was a draft. The bundle keeps the drafts, and the page leaves
 * them out unless `includeDrafts`. */
export async function resolveRootProjects(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | LogCapability | TexCapability>,
  root: string,
  includeDrafts: boolean,
): Promise<Either<Diagnostic[], ResolvedRoot>> {
  // The site lists each video with the first paragraph of its first chapter, so it loads the
  // chapters of each listed video. It draws no thumbnail: the page draws them. A chapter that loads
  // with the entry stops the site (ADR 16).
  const resolved = await withRoot(
    capabilities,
    root,
    includeDrafts,
    async (built): Promise<Either<Diagnostic[], BuiltRoot & { projects: LocalVideo[] }>> => {
      const loaded = await Promise.all(built.ids.map((id) => built.project(id)));
      const failed = loaded.flatMap((project) => (project._tag === "Left" ? project.left : []));
      if (failed.length > 0) return { _tag: "Left", left: failed };
      const projects = loaded.flatMap((project) => (project._tag === "Right" ? [project.right] : []));
      const problems = [...(await partFindings(capabilities, built.bundle, projects)).values()].flat();
      if (problems.length > 0) return { _tag: "Left", left: problems };
      return { _tag: "Right", right: { ...built, projects } };
    },
  );
  if (resolved._tag === "Left") return resolved;
  const { declared, bundle, inputs, workspace, projects } = resolved.right;
  const engine = await getEngineMemoized(capabilities);
  const run = { command: "site", entry: root, series: workspace.root !== "video", includeDrafts, one: false };
  const videos = workspace.videos.map((video) => ({ id: video.id, draft: video.draft ?? false }));
  for (const { skip } of planned(engine, () => engine.engine.runVideos(run, videos)))
    if (skip != null) capabilities.log.out(skip);
  // The voices that `--copy-assets` bundles besides the aula voice (#1560): `bundle.voices` of the
  // root's aula.json.
  const bundledVoices = declared.bundle?.voices ?? [];
  const { root: kind, title, description, series } = workspace;
  return {
    _tag: "Right",
    right: {
      root: kind,
      language: declared.language,
      title,
      description,
      series,
      projects,
      bundle,
      inputs,
      bundled: bundledVoices,
    },
  };
}
