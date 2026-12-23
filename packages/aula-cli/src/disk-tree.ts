// The files of the disk as a `Tree` (`diskTree`), for the bundle of a repository.
//
// `diskTree` names the files by their paths from `folder` (so source maps have those paths
// and never leak local disk paths); its `diskPath` is that of
// aula-project/program, the one `aula export` uses, so a package in `node_modules` is the
// copy the host really loaded in every command.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import type { RunStorageCapability } from "aula-engine";

import type { Tree } from "aula-project";
import { diskPath } from "aula-project/program";
import type { FsCapability } from "aula-voice/program";

/** A `Tree` backed by `folder` on disk, plus `diskPath` to map the paths from `folder` (the
 * `diskPath` of aula-project/program) to their absolute paths. */
export interface DiskTree extends Tree {
  diskPath(virtualPath: string): string;
}

/** Reads files by their paths from `folder`. */
export function diskTree(capabilities: Capabilities<FsCapability | RunStorageCapability>, folder: string): DiskTree {
  const repository = path.resolve(folder);
  const resolve = (virtualPath: string): string => diskPath(capabilities, repository, virtualPath);

  return {
    diskPath: resolve,
    read: async (file) => {
      const full = resolve(file);
      const isFile = capabilities.fs.existsSync(full) && (await capabilities.fs.stat(full)).isFile();
      return isFile ? capabilities.fs.readFile(full, "utf8") : null;
    },
  };
}
