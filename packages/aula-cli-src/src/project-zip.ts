// The files of a project zip (`aula bundle`) on the disk: @beff/aula-bundle finds the packages
// that the project imports, and this file adds the files of the project folder as they are.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { Bundler, Tree } from "@beff/aula-bundle";
import { packageFiles } from "@beff/aula-bundle/zip";
import { Problems } from "@beff/aula-project";
import type { FsCapability } from "./capabilities.ts";

/** The files of the folder `root` on the disk, by paths from it. */
export function diskTree(capabilities: Capabilities<FsCapability>, root: string): Tree {
  const kind = async (file: string): Promise<"file" | "folder" | null> => {
    const full = path.join(root, file);
    if (!capabilities.fs.existsSync(full)) return null;
    const stat = await capabilities.fs.stat(full);
    return stat.isFile() ? "file" : stat.isDirectory() ? "folder" : null;
  };
  /** The names of the subfolders or of the files of `folder`. */
  const names = async (folder: string, of: "file" | "folder"): Promise<string[]> => {
    if ((await kind(folder)) !== "folder") return [];
    const found: string[] = [];
    for (const name of await capabilities.fs.readdir(path.join(root, folder))) {
      if ((await kind(folder === "" ? name : `${folder}/${name}`)) === of) found.push(name);
    }
    return found.toSorted();
  };
  return {
    read: async (file) =>
      (await kind(file)) === "file" ? capabilities.fs.readFile(path.join(root, file), "utf8") : null,
    list: (folder) => names(folder, "folder"),
    files: (folder) => names(folder, "file"),
  };
}

/** The files of the zip of the project in `folder` (a path from `root`): each
 * path in the zip, and the path from `root` that it is read from. */
export async function projectFiles(
  capabilities: Capabilities<FsCapability>,
  bundler: Bundler,
  root: string,
  folder: string,
): Promise<Map<string, string>> {
  const tree = diskTree(capabilities, root);
  const found = await packageFiles(bundler, tree, folder);
  // A bundle error has esbuild's messages: the CLI prints them.
  if (found._tag === "Left") throw new Problems(found.left);
  const files = found.right;
  for (const name of await capabilities.fs.readdir(path.join(root, folder), { recursive: true })) {
    const file = name.split(path.sep).join("/");
    if (file.split("/").some((part) => part === "node_modules" || part.startsWith("."))) continue;
    if ((await capabilities.fs.stat(path.join(root, folder, file))).isFile()) files.set(file, `${folder}/${file}`);
  }
  return files;
}
