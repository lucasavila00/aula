// The repository host of the commands: the commands of a repository
// loaded from its bundle take their host from `withRepository` (repository-load.ts); this host
// names files from the fault handler and of a project made in code. One host resolves a file
// that exists from the folder of `aula.json` and reads a file by its name from the working
// directory (or from the tree of the bundle).

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { Host, MediaSource, RunStorageCapability } from "aula-engine";
import { diskPath, host as diskHost } from "aula-project/program";
import type { FsCapability } from "aula-project/program";

const SELF = new URL(import.meta.url).pathname;

/** What the repository host takes besides its folders: the source-mapped frames of a bundle,
 * the root of the tree of the bundle for its files and names, and the glue files that have no name. */
interface RepositoryHostOptions {
  frames?: Host["frames"] | null | undefined;
  treeRoot?: string | null | undefined;
  glue?: readonly string[] | null | undefined;
}

/** The one host of the CLI for the repository `folder`, named from `repository` (the working
 * directory). `exists` reads a path, such as a source of a paragraph, from `folder` (#1589);
 * `media` reads a file by the name the host gives it: from `repository`, `node_modules` from
 * its package folder, and from the tree of the bundle when the path is in it. A file of the
 * tree is named through its path on the disk first. */
export function repositoryHost(
  capabilities: Capabilities<FsCapability | RunStorageCapability>,
  repository: string,
  folder: string,
  options?: RepositoryHostOptions | null | undefined,
): Host {
  const base = diskHost(capabilities, repository, options?.glue ?? [SELF]);
  const root = options?.treeRoot;
  const inTree = root == null ? null : (file: string): string => diskPath(capabilities, root, file);
  const baseName = base.name.bind(base);
  const baseFrames: Host["frames"] = base.frames.bind(base);
  const name =
    inTree == null
      ? baseName
      : (file: string): string | undefined | null => {
          if (file === "" || /^[a-z][a-z0-9+.-]*:/i.test(file)) return undefined;
          return baseName(inTree(file));
        };
  const media = (file: string): MediaSource | undefined | null => {
    const candidates: string[] = [];
    if (file.startsWith("node_modules/")) {
      if (inTree != null) candidates.push(inTree(file));
      candidates.push(diskPath(capabilities, repository, file));
    } else {
      candidates.push(path.resolve(repository, file));
      if (inTree != null) candidates.push(inTree(file));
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
