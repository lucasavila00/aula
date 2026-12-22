// The host of a Node run and the repository host of the commands: the commands of a repository
// loaded from its bundle take their host from `withRepository` (workspace-load.ts); this host
// names files from the fault handler and of a project made in code. One host resolves a file
// that exists from the folder of `aula.json` and reads a file by its name from the working
// directory (or from the tree of the bundle).

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { Host, MediaSource, RunStorageCapability } from "aula-engine";
import { diskPath, host as nodeHost } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

import type { DiskTree } from "./bundler.ts";

/** True when `file` exists. */
export function exists(capabilities: Capabilities<FsCapability>, file: string | URL): boolean {
  return capabilities.fs.existsSync(file);
}

const SELF = new URL(import.meta.url).pathname;

/** What the repository host takes besides its folders: the source-mapped frames of a bundle,
 * the tree of the bundle for its files and names, and the glue files that have no name. */
interface RepositoryHostOptions {
  frames?: Host["frames"] | null | undefined;
  tree?: Pick<DiskTree, "diskPath"> | null | undefined;
  glue?: readonly string[] | null | undefined;
}

/** The one host of the CLI for the repository `folder`, named from `repository` (the working
 * directory). `exists` reads a path, such as a source of a paragraph, from `folder` (#1589);
 * `media` reads a file by the name the host gives it: from `repository`, `node_modules` from
 * its package folder, and from the tree of the bundle when the path is in it. A file of the
 * tree is named through `tree.diskPath` first. */
export function repositoryHost(
  capabilities: Capabilities<FsCapability | RunStorageCapability>,
  repository: string,
  folder: string,
  options?: RepositoryHostOptions | null | undefined,
): Host {
  const base = nodeHost(capabilities, repository, options?.glue ?? [SELF]);
  const tree = options?.tree;
  const baseName = base.name.bind(base);
  const baseFrames: Host["frames"] = base.frames.bind(base);
  const name =
    tree == null
      ? baseName
      : (file: string): string | undefined | null => {
          if (file === "" || /^[a-z][a-z0-9+.-]*:/i.test(file)) return undefined;
          return baseName(tree.diskPath(file));
        };
  const media = (file: string): MediaSource | undefined | null => {
    const candidates: string[] = [];
    if (file.startsWith("node_modules/")) {
      if (tree != null) candidates.push(tree.diskPath(file));
      candidates.push(diskPath(capabilities, repository, file));
    } else {
      candidates.push(path.resolve(repository, file));
      if (tree != null) candidates.push(tree.diskPath(file));
    }
    for (const at of new Set(candidates)) {
      const stat = capabilities.fs.statSync(at, { throwIfNoEntry: false });
      if (stat?.isFile() === true) {
        return { size: stat.size, read: () => new Uint8Array(capabilities.fs.readFileSync(at)) };
      }
    }
    return undefined;
  };
  return {
    frames: options?.frames ?? baseFrames,
    name,
    exists: (file) => capabilities.fs.existsSync(path.resolve(folder, file)),
    media,
  };
}

/** The host of the CLI, with `repository` (the working directory). This file is glue too: it
 * imports the project. */
export function host(capabilities: Capabilities<FsCapability | RunStorageCapability>, repository: string): Host {
  return repositoryHost(capabilities, repository, repository);
}
