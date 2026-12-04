// The project of a command: @beff/aula-project loads it, with this process's `import()`. Each
// command takes the path of the project folder. The CLI entry loads the project one time, and the
// commands take its `ProjectDefinition`.

import type { Capabilities } from "@beff/diy";

import type { ProjectDefinition } from "@beff/aula";
import type { Host } from "@beff/aula/run";
import { host as nodeHost, loadProject as load } from "@beff/aula-project/node";
import type { FsCapability } from "./capabilities.ts";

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
  return load(capabilities, (url) => import(url), root, folder, only, [SELF]);
}
