// The files of the disk as a `Tree` (`diskTree`), for the bundle of a repository.
//
// `diskTree` names the files by their paths from `folder` (so source maps have those paths
// and never leak local disk paths); its `diskPath` is that of
// aula-project/program, the one `aula export` uses, so a package in `node_modules` is the
// copy the host really loaded in every command. A package that is a link to a folder in
// `folder` has the real path of that folder (`real`, #1072).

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

/** Reads the files in `folder` by their paths from it. `real` gives the real path of a linked package
 * folder that is in `folder` (#1072). */
export function diskTree(capabilities: Capabilities<FsCapability | RunStorageCapability>, folder: string): DiskTree {
  const repository = path.resolve(folder);
  const resolve = (virtualPath: string): string => diskPath(capabilities, repository, virtualPath);

  const kind = async (full: string): Promise<"file" | "folder" | null | undefined> => {
    if (!capabilities.fs.existsSync(full)) return null;
    const stat = await capabilities.fs.stat(full);
    return stat.isFile() ? "file" : stat.isDirectory() ? "folder" : null;
  };

  /** The names of the subfolders of `sub`. */
  const folders = async (sub: string): Promise<string[]> => {
    const full = sub === "" ? repository : resolve(sub);
    if ((await kind(full)) !== "folder") return [];
    const found: string[] = [];
    for (const name of await capabilities.fs.readdir(full)) {
      if ((await kind(path.join(full, name))) === "folder") found.push(name);
    }
    return found.toSorted();
  };

  /** The path of `sub` from the real folder of the repository, after links. */
  const real = async (sub: string): Promise<string | null | undefined> => {
    const full = resolve(sub);
    if ((await kind(full)) !== "folder") return null;
    const relative = path.relative(await capabilities.fs.realpath(repository), await capabilities.fs.realpath(full));
    const parts = relative.split(path.sep);
    if (path.isAbsolute(relative) || parts[0] === ".." || parts.includes("node_modules")) return null;
    return parts.join("/");
  };

  return {
    diskPath: resolve,
    real,
    read: async (file) => {
      const full = resolve(file);
      return (await kind(full)) === "file" ? capabilities.fs.readFile(full, "utf8") : null;
    },
    list: folders,
  };
}
