// The files of a project zip (`aula bundle`): the project folder as it is, at the root of the zip,
// and `node_modules/<name>/` for each package that the project imports. So the zip is a project
// folder that carries its packages: the web app bundles its `index.ts` as it bundles a folder.
//
// The package files come from a bundle run, not from a list: the bundle step of the web app
// (@beff/aula-bundle) bundles the project from the disk, and esbuild names the files it read. A file of
// an installed package is read through the links of pnpm, at its path in `node_modules`. A
// package of the workspace (a kit) goes to `node_modules/<name>/` of the zip, as a package from
// npm. The packages that the player provides (`@beff/aula`, `@beff/aula-method`) stay out. Each
// package in the zip has its package.json. The zip has no root package.json.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import { bundle, type Esbuild, type ImportMap, type Tree } from "@beff/aula-bundle";
import { Problems } from "@beff/aula-project";
import type { FsCapability } from "./capabilities.ts";
import { Parsers } from "./parsers.ts";

/** The packages that the player provides: external in the bundle run, so not in the zip. */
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

/** The folder and the name of the package (not installed: a workspace package) that holds `file`. A file in no package
 * throws: a project uses only its own folder and packages. */
async function workspacePackage(tree: Tree, file: string, project: string): Promise<{ folder: string; name: string }> {
  for (let folder = path.posix.dirname(file); folder !== "."; folder = path.posix.dirname(folder)) {
    const text = await tree.read(`${folder}/package.json`);
    const name = text === null ? undefined : Parsers.PackageJson.parse(JSON.parse(text)).name;
    if (name !== undefined) return { folder, name };
  }
  throw new Error(
    `${project}/ imports ${file}, which is not in the project folder and not in a package: move the file into ${project}/, or import it from a package (a kit)`,
  );
}

/** The package folder in `node_modules` that holds `file`, or null. */
const installedPackage = (file: string): string | null =>
  /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1] ?? null;

/** The files of the zip of the project in `folder` (a path from `root`): each
 * path in the zip, and the path from `root` that it is read from. */
export async function projectFiles(
  capabilities: Capabilities<FsCapability>,
  esbuild: Esbuild,
  root: string,
  folder: string,
): Promise<Map<string, string>> {
  const tree = diskTree(capabilities, root);
  const imports: ImportMap = Object.fromEntries(PLAYER.map((name) => [name, name]));
  const bundled = await bundle(esbuild, tree, `${folder}/index.ts`, imports);
  // A bundle error has esbuild's messages: the CLI prints them.
  if (bundled._tag === "Left") throw new Problems(bundled.left);
  const files = new Map<string, string>();
  for (const file of bundled.right.inputs) {
    if (file.startsWith(`${folder}/`)) continue;
    const at = file.indexOf("node_modules/");
    if (at >= 0) {
      // An installed package keeps its path from the first node_modules folder.
      files.set(file.slice(at), file);
      const installed = installedPackage(file);
      if (installed !== null && (await tree.read(`${installed}/package.json`)) !== null) {
        files.set(`${installed.slice(at)}/package.json`, `${installed}/package.json`);
      }
      continue;
    }
    const found = await workspacePackage(tree, file, folder);
    files.set(`node_modules/${found.name}/${file.slice(found.folder.length + 1)}`, file);
    files.set(`node_modules/${found.name}/package.json`, `${found.folder}/package.json`);
  }
  for (const name of await capabilities.fs.readdir(path.join(root, folder), { recursive: true })) {
    const file = name.split(path.sep).join("/");
    if (file.split("/").some((part) => part === "node_modules" || part.startsWith("."))) continue;
    if ((await capabilities.fs.stat(path.join(root, folder, file))).isFile()) files.set(file, `${folder}/${file}`);
  }
  return files;
}
