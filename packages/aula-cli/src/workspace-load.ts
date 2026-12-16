// Load the videos of a workspace the same way `aula site` and `aula web` do: from an already-built
// `WorkspaceBundle` of the entry module that its `aula.json` names, with
// `@beff/aula-method` stubbed so chapter checks never run.
// The host reads the files of the folder, so the text of a chapter reads as in `aula check` (the
// article of a video, #1261, and the first paragraph of its page).
// One resolver turns a root folder into the list of videos; draft filtering is shared.

import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";

import {
  bundleWorkspace,
  type ImportMap,
  thumbnailFiles,
  declaredEntryTree,
  noAulaJson,
  ROOT_ENTRY,
  SOURCE_PREFIX,
  type WorkspaceBundle,
  draftSkipMessage,
  listedProjects,
  loadBuiltVideos,
  type LoadedWorkspace,
  type LocalVideo,
  workspaceHost,
} from "aula-project";
import { declaredRoot, missingModuleError, writtenBundle } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import type { BundledVoices } from "aula-music";
import { bundleFrames, original, registerSourceMap } from "aula-video";
import {
  type Diagnostic,
  type Either,
  type EngineCapability,
  initG2p,
  Lazy,
  Problems,
  type Host,
  type MediaSource,
} from "aula-engine";
import { lazyTex } from "aula-engine/node";

import { recommendedVoice } from "@beff/aula";

import { nodeBundler, nodeTree, stoppable } from "./bundler.ts";
import type { LogCapability } from "./capabilities.ts";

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

/** The videos of an already-built `WorkspaceBundle`, and the entry file of the thumbnail of each
 * (by id) or the diagnostics of the thumbnails (`thumbnailFiles`). */
async function loadWorkspaceProjects(
  capabilities: Capabilities<EngineCapability | FsCapability>,
  workspaceBundle: WorkspaceBundle,
  media: Host["media"],
  includeDrafts: boolean,
): Promise<{ workspace: LoadedWorkspace; thumbnails: Map<string, Either<Diagnostic[], string>> }> {
  await using scratch = await tempFolder(capabilities, path.join(os.tmpdir(), "aula-workspace-"));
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
      registerSourceMap(pathToFileURL(at).href, map, SOURCE_PREFIX);
      registerSourceMap(at, map, SOURCE_PREFIX);
    },
  );
  // The text of a chapter runs its code, which can make a formula (`MathTex`, `Tex`): the first
  // one loads MathJax. The site lists the first paragraph of each video: its words need the G2P.
  lazyTex();
  const engine = await capabilities.getEngine();
  await initG2p(engine);
  // `web` and `site` list and render each video for the voice that it recommends: the viewer's
  // pick resolves again in the browser (#1461).
  const loaded = await loadBuiltVideos(
    capabilities,
    workspaceBundle,
    workspaceHost(bundleFrames(engine, original), media),
    modules,
    recommendedVoice,
  );
  if (loaded._tag === "Left") throw new Problems(loaded.left);
  // The thumbnails of the listed videos, while the files are there: each thunk imports its entry
  // file.
  const listed = listedProjects(loaded.right.projects, { includeDrafts });
  const thumbnails = await thumbnailFiles(workspaceBundle.outputs, listed, modules);
  return { workspace: loaded.right, thumbnails };
}

/** The bundle of the entry module of `root`, its videos and the entry file of the thumbnail of
 * each listed video (or its diagnostics). Throws `no-aula-json` when the root has no `aula.json`,
 * `bad-entry` naming its `aula.json` when a declared entry or theme module does not exist, and the
 * errors of the bundle. */
async function builtRoot(
  capabilities: Capabilities<EngineCapability | FsCapability>,
  root: string,
  includeDrafts: boolean,
): Promise<{
  declared: NonNullable<Awaited<ReturnType<typeof declaredRoot>>>;
  bundle: WorkspaceBundle;
  inputs: string[];
  workspace: LoadedWorkspace;
  thumbnails: Map<string, Either<Diagnostic[], string>>;
}> {
  const declared = await declaredRoot(capabilities, root, root);
  if (declared == null) throw new Problems([noAulaJson(root)]);
  if (!capabilities.fs.existsSync(declared.entry)) throw missingModuleError(root, declared, "entry");
  if (!capabilities.fs.existsSync(declared.theme)) throw missingModuleError(root, declared, "theme");
  const tree = nodeTree(capabilities, root);
  await using lazies = Lazy.scope();
  const bundler = nodeBundler(lazies.async(async () => stoppable(await import("esbuild-wasm"))));
  const rel = (at: string): string => path.relative(root, at).split(path.sep).join("/");
  const modules = {
    file: "aula.json",
    entryWritten: declared.entryWritten,
    themeWritten: declared.themeWritten,
    entryPath: rel(declared.entry),
    themePath: declared.themeSpecifier ?? rel(declared.theme),
    language: declared.language,
    warningsAreErrors: declared.warningsAreErrors,
  };
  const bundled = await bundleWorkspace(bundler, declaredEntryTree(tree, modules), path.basename(root), ROOT_ENTRY);
  if (bundled._tag === "Left") throw new Problems(bundled.left);
  const { inputs } = bundled.right;
  const bundle = includeDrafts ? { ...bundled.right.bundle, includeDrafts: true } : bundled.right.bundle;
  // The files of the folder, by their paths in the bundle: a file of a package out of the folder
  // is where the tree finds the package.
  const media = (file: string): MediaSource | undefined | null => {
    const at = tree.diskPath(file);
    if (!capabilities.fs.existsSync(at) || !capabilities.fs.statSync(at).isFile()) return undefined;
    return { size: capabilities.fs.statSync(at).size, read: () => new Uint8Array(capabilities.fs.readFileSync(at)) };
  };
  const { workspace, thumbnails } = await loadWorkspaceProjects(capabilities, bundle, media, includeDrafts);
  return { declared, bundle, inputs, workspace, thumbnails };
}

/** The diagnostics of the thumbnail of each listed video of `root`, by its id, as `aula site`
 * finds them: `aula check` of a whole video gives them (ADR 16). */
export async function thumbnailFindings(
  capabilities: Capabilities<EngineCapability | FsCapability>,
  root: string,
  includeDrafts: boolean,
): Promise<Map<string, Diagnostic[]>> {
  const { thumbnails } = await builtRoot(capabilities, root, includeDrafts);
  return new Map([...thumbnails].map(([id, file]) => [id, file._tag === "Left" ? file.left : []]));
}

/** The videos of the entry module of `root` after draft filtering: one shared path for web and
 * site. Prints a skip line for each draft left out. Throws as `builtRoot`, and the diagnostics of
 * the thumbnails (ADR 10). An empty `projects` with skip lines means every video was a draft. The
 * bundle keeps the drafts, and the page leaves them out unless `includeDrafts`. */
export async function resolveRootProjects(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability>,
  root: string,
  includeDrafts: boolean,
): Promise<{
  root: LoadedWorkspace["root"];
  /** The `language` of the root's `aula.json`. */
  language: NarrationLanguage;
  title: string;
  description: LoadedWorkspace["description"];
  series: LoadedWorkspace["series"];
  loaded: LocalVideo[];
  projects: LocalVideo[];
  bundle: WorkspaceBundle;
  inputs: string[];
  bundled: BundledVoices;
  /** The entry file of the thumbnail of each listed video, by its id. */
  thumbnails: Map<string, string>;
}> {
  const { declared, bundle, inputs, workspace, thumbnails } = await builtRoot(capabilities, root, includeDrafts);
  // A thumbnail that the page cannot load alone, or that does not draw, stops the site (ADR 10).
  const problems = [...thumbnails.values()].flatMap((file) => (file._tag === "Left" ? file.left : []));
  if (problems.length > 0) throw new Problems(problems);
  const files = new Map(
    [...thumbnails].flatMap(([id, file]) => (file._tag === "Right" ? [[id, file.right] as const] : [])),
  );
  const loaded = workspace.projects;
  const projects = listedProjects(loaded, { includeDrafts });
  for (const project of loaded) {
    if (project.draft && !includeDrafts) capabilities.log.out(draftSkipMessage(project.id));
  }
  // The voices that `--copy-assets` bundles besides the aula voice (#1560): `bundle.voices` of the
  // root's aula.json.
  const bundledVoices = declared.bundle?.voices ?? [];
  const { root: kind, title, description, series } = workspace;
  return {
    root: kind,
    language: declared.language,
    title,
    description,
    series,
    loaded,
    projects,
    bundle,
    inputs,
    bundled: bundledVoices,
    thumbnails: files,
  };
}
