// Load the projects of a workspace the same way `aula site` / `aula web` / `aula check` do: from
// an already-built `WorkspaceBundle`, with `@beff/aula-method` stubbed so chapter checks never run.
// One resolver turns a root folder into the project list; draft filtering is shared.

import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import { v8Frames } from "@beff/aula-core/run";
import {
  bundleProjects,
  bundleWorkspace,
  type ImportMap,
  NO_PROJECT_MESSAGE,
  type WorkspaceBundle,
} from "@beff/aula-bundle";
import {
  draftSkipMessage,
  listedProjects,
  loadBuiltProjects,
  type LocalProject,
  type ModulesLike,
  Problems,
  workspaceHost,
  wrongArgument,
} from "@beff/aula-project";

import { createNodeBundler, nodeTree } from "./bundler.ts";
import type { FsCapability, LogCapability } from "./capabilities.ts";

/** Stub for `@beff/aula-method` while reading project metadata: `loadBuiltProjects` only reads
 * `defineProject` (title, chapters, draft) and never runs chapter checks. Keeping it external
 * avoids importing the userspace `@beff/aula-method` package from the CLI. */
const METHOD_STUB = "export const paragraph = () => () => ({});\n";

/** Loads the projects of an already-built `WorkspaceBundle`. */
async function loadWorkspaceProjects(
  capabilities: Capabilities<FsCapability>,
  workspaceBundle: WorkspaceBundle,
): Promise<LocalProject[]> {
  const scratch = await capabilities.fs.mkdtemp(path.join(os.tmpdir(), "aula-workspace-"));
  let count = 0;
  try {
    const method = path.join(scratch, "aula-method.mjs");
    await capabilities.fs.writeFile(method, METHOD_STUB);
    // Prefer the CLI's bundled public entry (published CLI has no `@beff/aula` dependency);
    // fall back to resolving the workspace package when running from sources.
    const bundledAula = path.join(path.dirname(fileURLToPath(import.meta.url)), "aula.js");
    const player: ImportMap = {
      "@beff/aula": existsSync(bundledAula) ? pathToFileURL(bundledAula).href : import.meta.resolve("@beff/aula"),
      "@beff/aula-method": pathToFileURL(method).href,
    };
    const modules: ModulesLike = {
      load: async ({ code }) => {
        count += 1;
        const file = path.join(scratch, `bundle-${String(count)}.mjs`);
        await capabilities.fs.writeFile(file, code);
        const url = pathToFileURL(file).href;
        return { url, exports: (await import(url)) as unknown };
      },
    };
    const loaded = await loadBuiltProjects(workspaceBundle, workspaceHost(v8Frames), modules, player);
    if (loaded._tag === "Left") throw new Problems(loaded.left);
    return loaded.right;
  } finally {
    await capabilities.fs.rm(scratch, { recursive: true, force: true });
  }
}

/** Folder label for a skip line: path from the workspace root, or the root's name when the
 * project is at the root. */
function projectFolderLabel(root: string, project: LocalProject): string {
  return project.folder === "" ? path.basename(root) : project.folder;
}

/** The projects of `root` after draft filtering: one shared path for check / web / site. Prints a
 * skip line for each draft left out. Throws `NO_PROJECT_MESSAGE` when the root has no project at
 * all. An empty `projects` with skip lines means every project was a draft. */
export async function resolveRootProjects(
  capabilities: Capabilities<FsCapability | LogCapability>,
  root: string,
  includeDrafts: boolean,
): Promise<{
  loaded: LocalProject[];
  projects: LocalProject[];
  bundle: WorkspaceBundle;
  inputs: string[];
}> {
  const tree = nodeTree(capabilities, root);
  const name = path.basename(root);
  const bundler = createNodeBundler();
  try {
    const bundled = await bundleWorkspace(bundler, tree, name);
    if (bundled._tag === "Left") throw new Problems(bundled.left);
    let bundle = bundled.right.bundle;
    const inputs = bundled.right.inputs;
    const loaded = await loadWorkspaceProjects(capabilities, bundle);
    if (loaded.length === 0) throw new Error(NO_PROJECT_MESSAGE);
    const projects = listedProjects(loaded, { includeDrafts });
    for (const project of loaded) {
      if (project.draft && !includeDrafts) {
        capabilities.log.out(draftSkipMessage(projectFolderLabel(root, project)));
      }
    }
    if (projects.length !== loaded.length) {
      const keep = new Set(projects.map((project) => project.name));
      const filtered = bundle.projects.filter((project) => keep.has(project.name));
      if (filtered.length > 0) {
        const rebundled = await bundleProjects(bundler, tree, name, filtered);
        if (rebundled._tag === "Left") throw new Problems(rebundled.left);
        bundle = rebundled.right.bundle;
      } else {
        bundle = { ...bundle, projects: [], code: "export default [];\n", map: "{}" };
      }
    }
    if (includeDrafts) bundle = { ...bundle, includeDrafts: true };
    return { loaded, projects, bundle, inputs };
  } finally {
    await bundler.stop();
  }
}

/** Absolute folder of one listed project under `root`. */
export function projectFolderOf(root: string, project: LocalProject): string {
  return project.folder === "" ? root : path.join(root, project.folder);
}

/** Resolves `root` for a singleton command: after draft filtering there must be exactly one
 * project. Prints the shared skip lines. */
export async function resolveOneProject(
  capabilities: Capabilities<FsCapability | LogCapability>,
  root: string,
  includeDrafts: boolean,
  command: string,
): Promise<{ folder: string; project: LocalProject }> {
  const { projects } = await resolveRootProjects(capabilities, root, includeDrafts);
  if (projects.length === 1) {
    const project = projects[0];
    if (project === undefined) throw new Error("resolveOneProject: missing project");
    return { folder: projectFolderOf(root, project), project };
  }
  throw wrongArgument(
    `aula ${command} needs exactly one project after filtering`,
    projects.length === 0
      ? "pass a project folder, or pass --include-drafts when the project is a draft"
      : "pass a project folder, not a playlist folder with more than one project",
  );
}
