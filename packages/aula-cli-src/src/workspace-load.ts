// Load the projects of a workspace the same way `aula site` does: from an already-built
// `WorkspaceBundle`, with `@beff/aula-method` stubbed so chapter checks never run.

import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import { v8Frames } from "@beff/aula-core/run";
import {
  bundleWorkspace,
  type ImportMap,
  NO_PROJECT_MESSAGE,
  type WorkspaceBundle,
} from "@beff/aula-bundle";
import {
  listedProjects,
  loadBuiltProjects,
  type LocalProject,
  type ModulesLike,
  Problems,
  workspaceHost,
} from "@beff/aula-project";

import { createNodeBundler, nodeTree } from "./bundler.ts";
import type { FsCapability } from "./capabilities.ts";

/** Stub for `@beff/aula-method` while reading project metadata: `loadBuiltProjects` only reads
 * `defineProject` (title, chapters, draft) and never runs chapter checks. Keeping it external
 * avoids importing the userspace `@beff/aula-method` package from the CLI. */
const METHOD_STUB = "export const paragraph = () => () => ({});\n";

/** Loads the projects of an already-built `WorkspaceBundle`. */
export async function loadWorkspaceProjects(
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

/** Absolute folders of the projects `aula check` should run on under `root`: the same
 * `bundleWorkspace` + `listedProjects` resolution as `aula web` / `aula site` (a single project
 * folder is checked even when `draft: true`; a playlist omits drafts). Throws
 * `NO_PROJECT_MESSAGE` when none remain. */
export async function checkProjectFolders(
  capabilities: Capabilities<FsCapability>,
  root: string,
): Promise<string[]> {
  const tree = nodeTree(capabilities, root);
  const bundler = createNodeBundler();
  try {
    const bundled = await bundleWorkspace(bundler, tree, path.basename(root));
    if (bundled._tag === "Left") throw new Problems(bundled.left);
    const loaded = await loadWorkspaceProjects(capabilities, bundled.right.bundle);
    const published = listedProjects(loaded);
    if (published.length === 0) throw new Error(NO_PROJECT_MESSAGE);
    return published.map((project) => (project.folder === "" ? root : path.join(root, project.folder)));
  } finally {
    await bundler.stop();
  }
}
