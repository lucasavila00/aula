// The host of a Node run and the repository host of the commands: the commands of a repository loaded from
// its bundle take their host from `withRepository` (workspace-load.ts); this host names files from the
// fault handler and of a project made in code.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { Host, RunStorageCapability } from "aula-engine";
import { host as nodeHost } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

/** True when `file` exists. */
export function exists(capabilities: Capabilities<FsCapability>, file: string | URL): boolean {
  return capabilities.fs.existsSync(file);
}

const SELF = new URL(import.meta.url).pathname;

/** The host of the CLI, with `repository` (the working directory). This file is glue too: it imports the
 * project. */
export function host(capabilities: Capabilities<FsCapability | RunStorageCapability>, repository: string): Host {
  return nodeHost(capabilities, repository, [SELF]);
}

/** The host of a run on the repository `folder` (absolute), named from `repository` (the working directory) as
 * `host`: `exists` reads a path, such as a source of a paragraph, from the repository (#1589). */
export function repositoryHost(
  capabilities: Capabilities<FsCapability | RunStorageCapability>,
  repository: string,
  folder: string,
): Host {
  return {
    ...host(capabilities, repository),
    exists: (file) => capabilities.fs.existsSync(path.resolve(folder, file)),
  };
}
