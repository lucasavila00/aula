// The asset files of the packages that a project imports (#922): the pictures, the clips and the
// fonts that a kit ships. A path of `asset`, `m.Image`, `embed` or `fonts` starts at the file that
// gives it, and a file of a kit is a file of its package. The resolver takes only the files with
// the extensions of `isAssetFile`, so a collector that takes every file of a package with those
// extensions carries every file that a scene of the project can load. The zip (`aula bundle`) and
// the site (`aula site`) use this one collector.

import { isAssetFile } from "@beff/aula-core/asset";

import type { Tree } from "./index.ts";
import { Parsers } from "./parsers.ts";

/** A package of a tree: its folder (a path from the root of the tree) and its name. */
export interface TreePackage {
  folder: string;
  name: string;
}

/** The folder of a path: "" for a path with no folder. */
const parent = (file: string): string => {
  const at = file.lastIndexOf("/");
  return at < 0 ? "" : file.slice(0, at);
};

/** The package in `node_modules` that holds `file`: its folder and its name. */
function installed(file: string): TreePackage | undefined {
  const match = /^(.*(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+))\//.exec(file);
  return match?.[1] === undefined || match[2] === undefined ? undefined : { folder: match[1], name: match[2] };
}

/** The package that holds `file` (a path from the root of `tree`): in `node_modules`, else the
 * nearest folder above it with a package.json that has a name. Undefined when no folder has one. */
export async function packageOf(tree: Tree, file: string): Promise<TreePackage | undefined> {
  const found = installed(file);
  if (found !== undefined) return found;
  for (let folder = parent(file); folder !== ""; folder = parent(folder)) {
    const text = await tree.read(`${folder}/package.json`);
    const name = text === null ? undefined : Parsers.PackageJson.parse(JSON.parse(text)).name;
    if (name !== undefined) return { folder, name };
  }
  return undefined;
}

/** The asset files (`isAssetFile`) under `folder` of `tree`, as paths from its root, in order: not
 * in `node_modules` (the packages of a package come in by their own imports), and not in a folder
 * whose name starts with `.`. */
export async function assetFiles(tree: Tree, folder: string): Promise<string[]> {
  const at = (name: string): string => (folder === "" ? name : `${folder}/${name}`);
  const own = (await tree.files?.(folder)) ?? [];
  const found = own.filter((name) => isAssetFile(name)).map(at);
  for (const sub of await tree.list(folder)) {
    if (sub === "node_modules" || sub.startsWith(".")) continue;
    found.push(...(await assetFiles(tree, at(sub))));
  }
  return found.toSorted();
}

/** The packages that the files `inputs` of a bundle (paths from the root of `tree`) are in, with
 * the asset files of each. A file of a project folder (`projects`) is not in a package. */
export async function packageAssets(
  tree: Tree,
  inputs: readonly string[],
  projects: readonly string[],
): Promise<(TreePackage & { files: string[] })[]> {
  const inProject = (file: string): boolean =>
    installed(file) === undefined && projects.some((folder) => folder === "" || file.startsWith(`${folder}/`));
  const seen = new Map<string, TreePackage>();
  for (const file of inputs) {
    if (inProject(file)) continue;
    const found = await packageOf(tree, file);
    if (found !== undefined && !seen.has(found.folder)) seen.set(found.folder, found);
  }
  const out: (TreePackage & { files: string[] })[] = [];
  for (const found of seen.values()) out.push({ ...found, files: await assetFiles(tree, found.folder) });
  return out;
}
