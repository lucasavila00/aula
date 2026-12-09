// The videos of a command: @beff/aula-project loads the `index.ts` of its folder, with a load that
// remaps `@beff/aula` to this CLI's public entries. The CLI entry loads it one time, and the
// commands take the `ProjectDefinition` of a video.

import type { Capabilities } from "@beff/diy";

import type { ProjectDefinition, SeriesDefinition } from "@beff/aula-core";
import type { Host } from "@beff/aula-core/run";
import { host as nodeHost, loadIndex as index, loadProject as load } from "@beff/aula-project/node";
import type { FsCapability } from "./capabilities.ts";
import { loadUserModule } from "./load-user.ts";

/** True when `file` exists. */
export function exists(capabilities: Capabilities<FsCapability>, file: string | URL): boolean {
  return capabilities.fs.existsSync(file);
}

const SELF = new URL(import.meta.url).pathname;

/** The host of the CLI, with `root` (the working directory). This file is glue too: it imports the
 * project. */
export function host(capabilities: Capabilities<FsCapability>, root: string): Host {
  return nodeHost(capabilities, root, [SELF]);
}

/** Imports the project module of `folder` (an absolute path), and with it every chapter module.
 * Throws Problems for a folder with no project module, a wrong export, or an import failure in
 * another chapter when `only` names chapters. */
export function loadProject(
  capabilities: Capabilities<FsCapability>,
  root: string,
  folder: string,
  only: readonly string[] = [],
): Promise<ProjectDefinition> {
  return load(capabilities, loadUserModule(), root, folder, only, [SELF]);
}

/** Imports the `index.ts` of `folder` (an absolute path): a video or a series. Throws Problems for
 * a folder with no `index.ts`, a wrong export, or an import failure in another chapter when `only`
 * names chapters. */
export function loadIndex(
  capabilities: Capabilities<FsCapability>,
  root: string,
  folder: string,
  only: readonly string[] = [],
): Promise<ProjectDefinition | SeriesDefinition> {
  return index(capabilities, loadUserModule(), root, folder, only, [SELF]);
}
