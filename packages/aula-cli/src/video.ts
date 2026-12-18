// The host of a Node run and the root host of the commands: the commands of a root loaded from
// its bundle take their host from `withRoot` (workspace-load.ts); this host names files from the
// fault handler and of a project made in code.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { EngineClient, Host } from "aula-engine";
import { host as nodeHost } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

/** True when `file` exists. */
export function exists(capabilities: Capabilities<FsCapability>, file: string | URL): boolean {
  return capabilities.fs.existsSync(file);
}

const SELF = new URL(import.meta.url).pathname;

/** The host of the CLI, with `root` (the working directory). This file is glue too: it imports the
 * project. */
export function host(capabilities: Capabilities<FsCapability>, engine: EngineClient, root: string): Host {
  return nodeHost(capabilities, engine, root, [SELF]);
}

/** The host of a run on the root `folder` (absolute), named from `root` (the working directory) as
 * `host`: `exists` reads a path, such as a source of a paragraph, from the root (#1589). */
export function rootHost(
  capabilities: Capabilities<FsCapability>,
  engine: EngineClient,
  root: string,
  folder: string,
): Host {
  return {
    ...host(capabilities, engine, root),
    exists: (file) => capabilities.fs.existsSync(path.resolve(folder, file)),
  };
}
