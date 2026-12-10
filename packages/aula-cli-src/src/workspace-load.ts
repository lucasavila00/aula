// Load the videos of a workspace the same way `aula site` and `aula web` do: from an already-built
// `WorkspaceBundle` of its `index.ts`, with `@beff/aula-method` stubbed so chapter checks never run.
// One resolver turns a root folder into the list of videos; draft filtering is shared.

import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";
import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";

import { framePath } from "@beff/aula-core/run";
import {
  bundleWorkspace,
  type ImportMap,
  INDEX,
  noIndexMessage,
  SOURCE_PREFIX,
  type WorkspaceBundle,
} from "@beff/aula-bundle";
import {
  bundleFrames,
  draftSkipMessage,
  listedProjects,
  loadBuiltVideos,
  type LoadedWorkspace,
  type LocalVideo,
  type ModulesLike,
  Problems,
  workspaceHost,
  wrongArgument,
} from "@beff/aula-video";

import { createNodeBundler, nodeTree } from "./bundler.ts";
import type { FsCapability, LogCapability } from "./capabilities.ts";
import { tempFolder } from "./temp.ts";

/** Stub for `@beff/aula-method` while reading project metadata: `loadBuiltVideos` only reads
 * `AulaVideo` (title, chapters, draft) and never runs chapter checks. Keeping it external
 * avoids importing the userspace `@beff/aula-method` package from the CLI. */
const METHOD_STUB = "export const paragraph = () => () => ({});\n";

/** Loads the videos of an already-built `WorkspaceBundle`. */
async function loadWorkspaceProjects(
  capabilities: Capabilities<FsCapability>,
  workspaceBundle: WorkspaceBundle,
): Promise<LoadedWorkspace> {
  await using scratch = await tempFolder(capabilities, path.join(os.tmpdir(), "aula-workspace-"));
  let count = 0;
  /** The source map of each bundle file, by its path: the frames of the user's code map through it
   * to the files of the tree (paths from the root), as in the app (aula-app's frames.ts). */
  const maps = new Map<string, TraceMap>();
  const original = (url: string, line: number, column: number): { file: string; line: number; column: number } => {
    const map = maps.get(framePath(url));
    const found = map === undefined ? undefined : originalPositionFor(map, { line, column: column - 1 });
    if (found?.source == null || found.line === null || found.column === null) return { file: url, line, column };
    const file = found.source.startsWith(SOURCE_PREFIX) ? found.source.slice(SOURCE_PREFIX.length) : found.source;
    return { file, line: found.line, column: found.column + 1 };
  };
  const method = path.join(scratch.path, "aula-method.mjs");
  await capabilities.fs.writeFile(method, METHOD_STUB);
  // Prefer the CLI's bundled public entry (published CLI has no `@beff/aula` dependency);
  // fall back to resolving the workspace package when running from sources.
  const bundledAula = path.join(path.dirname(fileURLToPath(import.meta.url)), "aula.js");
  const player: ImportMap = {
    "@beff/aula": existsSync(bundledAula) ? pathToFileURL(bundledAula).href : import.meta.resolve("@beff/aula"),
    "@beff/aula-method": pathToFileURL(method).href,
  };
  const modules: ModulesLike = {
    load: async ({ code, map }) => {
      count += 1;
      const file = path.join(scratch.path, `bundle-${String(count)}.mjs`);
      // The file has no map of its own: `original` maps its frames, and a runner that maps stacks
      // by the file's map (Vitest) would give other names.
      await capabilities.fs.writeFile(file, code.replace(/\n\/\/# sourceMappingURL=\S*\s*$/, "\n"));
      const url = pathToFileURL(file).href;
      maps.set(file, new TraceMap(map));
      return { url, exports: (await import(url)) as unknown };
    },
  };
  const loaded = await loadBuiltVideos(workspaceBundle, workspaceHost(bundleFrames(original)), modules, player);
  if (loaded._tag === "Left") throw new Problems(loaded.left);
  return loaded.right;
}

/** The videos of the `index.ts` of `root` after draft filtering: one shared path for web and site.
 * Prints a skip line for each draft left out. Throws `noIndexMessage` when the root has no
 * `index.ts`. An empty `projects` with skip lines means every video was a draft. The bundle keeps
 * the drafts, and the page leaves them out unless `includeDrafts`. */
export async function resolveRootProjects(
  capabilities: Capabilities<FsCapability | LogCapability>,
  root: string,
  includeDrafts: boolean,
): Promise<{
  title: string;
  loaded: LocalVideo[];
  projects: LocalVideo[];
  bundle: WorkspaceBundle;
  inputs: string[];
}> {
  if (!capabilities.fs.existsSync(path.join(root, INDEX))) throw wrongArgument(noIndexMessage(root));
  const tree = nodeTree(capabilities, root);
  await using bundler = createNodeBundler();
  const bundled = await bundleWorkspace(bundler, tree, path.basename(root));
  if (bundled._tag === "Left") throw new Problems(bundled.left);
  const { inputs } = bundled.right;
  const bundle = includeDrafts ? { ...bundled.right.bundle, includeDrafts: true } : bundled.right.bundle;
  const { title, projects: loaded } = await loadWorkspaceProjects(capabilities, bundle);
  const projects = listedProjects(loaded, { includeDrafts });
  for (const project of loaded) {
    if (project.draft && !includeDrafts) capabilities.log.out(draftSkipMessage(project.id));
  }
  return { title, loaded, projects, bundle, inputs };
}
