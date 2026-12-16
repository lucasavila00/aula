// The videos of a command: aula-video loads the entry module of its root, with a load that
// remaps `@beff/aula` to this CLI's public entries. The CLI entry loads it one time, and the
// commands take the resolved video (`ResolvedVideo`, #1461).

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ResolvedVideo } from "@beff/aula";
import type { Host } from "aula-engine";
import { host as nodeHost, type LoadedEntry, loadEntry as entry, loadVideo as load } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

import type { TaggerPtCapability } from "./capabilities.ts";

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

/** The host of a run on the root `folder` (absolute), named from `root` (the working directory) as
 * `host`: `exists` reads a path, such as a source of a paragraph, from the root (#1589). */
export function rootHost(capabilities: Capabilities<FsCapability>, root: string, folder: string): Host {
  return { ...host(capabilities, root), exists: (file) => capabilities.fs.existsSync(path.resolve(folder, file)) };
}

/** Imports the entry module of `folder` (an absolute path), and with it every chapter module,
 * and resolves its video `video` (an id; its one video when none) for the voice that it
 * recommends. Throws Problems for a folder with no `aula.json` or a wrong export; an import
 * error goes up as it is. */
export function loadVideo(
  capabilities: Capabilities<FsCapability>,
  root: string,
  folder: string,
  video?: string | null | undefined,
): Promise<ResolvedVideo> {
  return load(capabilities, loadUserModule(), root, folder, [SELF], undefined, video);
}

/** Imports the entry module that the `aula.json` of `folder` (an absolute path) names: a video
 * or a series. For a pt-BR root, it gives the Brazilian Portuguese tagger to the engine. Throws
 * Problems for a folder with no `aula.json` or a wrong export; an import error goes up as it is. */
export async function loadEntry(
  capabilities: Capabilities<FsCapability | TaggerPtCapability>,
  root: string,
  folder: string,
): Promise<LoadedEntry> {
  const loaded = await entry(capabilities, loadUserModule(), root, folder, [SELF]);
  if (loaded.language === "pt-BR") await capabilities.taggerPt();
  return loaded;
}
