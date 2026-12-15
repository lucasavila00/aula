// The videos of a command: aula-video loads the `index.ts` of its folder, with a load that
// remaps `@beff/aula` to this CLI's public entries. The CLI entry loads it one time, and the
// commands take the resolved video (`ResolvedVideo`, #1461).

import type { Capabilities } from "@beff/diy";

import type { ResolvedVideo } from "@beff/aula";
import type { Host } from "aula-engine";
import { host as nodeHost, type LoadedEntry, loadIndex as index, loadVideo as load } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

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

/** Imports the project module of `folder` (an absolute path), and with it every chapter module,
 * and resolves its video for the voice that it recommends. Throws Problems for a folder with no
 * project module or a wrong export; an import error goes up as it is. */
export function loadVideo(
  capabilities: Capabilities<FsCapability>,
  root: string,
  folder: string,
): Promise<ResolvedVideo> {
  return load(capabilities, loadUserModule(), root, folder, [SELF]);
}

/** Imports the `index.ts` of `folder` (an absolute path): a video or a series. Throws Problems for
 * a folder with no `index.ts` or a wrong export; an import error goes up as it is. */
export function loadIndex(
  capabilities: Capabilities<FsCapability>,
  root: string,
  folder: string,
): Promise<LoadedEntry> {
  return index(capabilities, loadUserModule(), root, folder, [SELF]);
}
