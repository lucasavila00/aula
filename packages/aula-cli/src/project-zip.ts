// The files of a project zip (`aula bundle`): the source files that the project uses, at their
// paths from the workspace root, so that the web app bundles the zip as it bundles a folder.
//
// The files come from a bundle run, not from a list: the bundle step of the web app (bundle.ts)
// bundles the kit and the project from the disk, and esbuild names the files it read. A file of
// an installed package is read through the links of pnpm, at its path in `node_modules`. A kit of
// the workspace goes to `node_modules/<kit>/` of the zip, as a kit from npm. The packages that the
// player provides (`@beff/aula`, `@beff/aula-method`) stay out. The zip also has the
// package.json of each package that it has files of, the other files of the project folder (the
// assets and the notes), and a root package.json whose "aula" field names the project module and
// the kit.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import { bundle, type Esbuild, type ImportMap, resolvePackage, type Tree } from "./bundle.ts";
import type { FsCapability } from "./capabilities.ts";
import { Parsers } from "./parsers.ts";

/** The packages that the player provides: external in the bundle runs, so not in the zip. */
const PLAYER = ["@beff/aula", "@beff/aula-method"];

/** The files of the folder `root` on the disk, by paths from it. */
function diskTree(capabilities: Capabilities<FsCapability>, root: string): Tree {
  const kind = async (file: string): Promise<"file" | "folder" | null> => {
    const full = path.join(root, file);
    if (!capabilities.fs.existsSync(full)) return null;
    const stat = await capabilities.fs.stat(full);
    return stat.isFile() ? "file" : stat.isDirectory() ? "folder" : null;
  };
  return {
    read: async (file) =>
      (await kind(file)) === "file" ? capabilities.fs.readFile(path.join(root, file), "utf8") : null,
    list: async (folder) => {
      if ((await kind(folder)) !== "folder") return [];
      const names: string[] = [];
      for (const name of await capabilities.fs.readdir(path.join(root, folder))) {
        if ((await kind(`${folder}/${name}`)) === "folder") names.push(name);
      }
      return names.toSorted();
    },
  };
}

/** The inputs of the bundle of `entry`; a bundle error throws with esbuild's messages. */
async function inputs(esbuild: Esbuild, tree: Tree, entry: string, external: readonly string[]): Promise<string[]> {
  const imports: ImportMap = Object.fromEntries(external.map((name) => [name, name]));
  const bundled = await bundle(esbuild, tree, entry, imports);
  if (bundled._tag === "Left") throw new Error(bundled.left);
  return bundled.right.inputs;
}

/** The folder of the package `name` that holds the module `module`. */
async function packageFolder(tree: Tree, module: string, name: string): Promise<string> {
  for (let folder = path.posix.dirname(module); folder !== "."; folder = path.posix.dirname(folder)) {
    const text = await tree.read(`${folder}/package.json`);
    if (text !== null && Parsers.PackageJson.parse(JSON.parse(text)).name === name) return folder;
  }
  throw new Error(`${module}: no package.json named "${name}" in its folder or above`);
}

/** The package folder in `node_modules` that holds `file`, or null. */
const installedPackage = (file: string): string | null =>
  /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1] ?? null;

/** The files of the zip of the project whose module is `entry` (a path from `root`), with the kit
 * `theme`: each path in the zip, and the path on the disk that it is read from (null for the
 * root package.json, which the zip has of its own). */
export async function projectFiles(
  capabilities: Capabilities<FsCapability>,
  esbuild: Esbuild,
  root: string,
  entry: string,
  theme: string,
): Promise<Map<string, string | null>> {
  const tree = diskTree(capabilities, root);
  const kitModule = await resolvePackage(tree, theme);
  const kit = await packageFolder(tree, kitModule, theme);
  const used = [
    ...(await inputs(esbuild, tree, kitModule, PLAYER)),
    ...(await inputs(esbuild, tree, entry, [...PLAYER, theme])),
  ];
  const zipPath = (file: string): string =>
    file.startsWith(`${kit}/`) ? `node_modules/${theme}/${file.slice(kit.length + 1)}` : file;
  const files = new Map<string, string | null>();
  const add = (file: string): void => {
    files.set(zipPath(file), file);
  };
  for (const file of used) {
    add(file);
    const installed = installedPackage(file);
    if (installed !== null && (await tree.read(`${installed}/package.json`)) !== null) {
      add(`${installed}/package.json`);
    }
  }
  add(`${kit}/package.json`);
  const folder = path.posix.dirname(entry);
  if (folder !== ".") {
    for (const name of await capabilities.fs.readdir(path.join(root, folder), { recursive: true })) {
      const file = `${folder}/${name.split(path.sep).join("/")}`;
      if (file.split("/").some((part) => part === "node_modules" || part.startsWith("."))) continue;
      if ((await capabilities.fs.stat(path.join(root, file))).isFile()) add(file);
    }
  }
  files.set("package.json", null);
  return files;
}

/** The root package.json of a project zip. */
export const zipManifest = (entry: string, theme: string): string =>
  `${JSON.stringify({ private: true, type: "module", aula: { entry, theme } }, null, 2)}\n`;
