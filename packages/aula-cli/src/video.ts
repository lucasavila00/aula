// The videos of a command: aula-video loads the entry module of its root, with a load that
// remaps `@beff/aula` to this CLI's public entries. The CLI entry loads it one time, and the
// commands take the resolved video (`ResolvedVideo`, #1461).

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ResolvedVideo } from "@beff/aula";
import type { EngineClient, Host, TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import { host as nodeHost, type LoadedEntry, loadEntry as entry, loadVideo as load } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

import type { LoadUserModuleCapability } from "./capabilities.ts";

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

/** Imports the entry module of `folder` (an absolute path), and resolves its video `video` (an
 * id; its one video when none) for the voice that it recommends, with its chapter modules. Throws Problems for a folder with no `aula.json` or a wrong export; an import
 * error goes up as it is. */
export function loadVideo(
  capabilities: Capabilities<
    AssetsCapability | FsCapability | RunStorageCapability | LoadUserModuleCapability | TexCapability
  >,
  root: string,
  folder: string,
  video?: string | null | undefined,
): Promise<ResolvedVideo> {
  return load(capabilities, capabilities.loadUserModule, root, folder, [SELF], undefined, video);
}

/** Imports the entry module that the `aula.json` of `folder` (an absolute path) names: a video
 * or a series. Throws Problems for a folder with no `aula.json` or a wrong export; an import
 * error goes up as it is. */
export function loadEntry(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | LoadUserModuleCapability>,
  root: string,
  folder: string,
): Promise<LoadedEntry> {
  return entry(capabilities, capabilities.loadUserModule, root, folder, [SELF]);
}
