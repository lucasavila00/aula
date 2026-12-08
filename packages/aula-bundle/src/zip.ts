// A project zip (`aula bundle`), in both directions. The zip is the project folder as it is, at
// its root, and `node_modules/<name>/` for each package that the project imports. So the zip is
// a project folder that carries its packages: the web app bundles its `index.ts` as it bundles a
// folder.
//
// The package files come from a bundle run, not from a list: `bundle` bundles the project from
// the tree, and esbuild names the files it read. A file of an installed package is read at its
// path in `node_modules`. A package of the workspace (a kit) goes to `node_modules/<name>/` of the
// zip, as a package from npm. The packages that the player provides (`PROVIDED`) stay out. Each
// package in the zip has its package.json, and the asset files of the package (`packageAssets`):
// the pictures, clips and fonts that a kit ships. The zip has no root package.json.

import { unzipSync, zipSync } from "fflate";

import type { Either } from "@beff/aula-core/errors";
import type { Diagnostic } from "@beff/aula-core/text";
import { bundle, type Bundler, type ImportMap, pathsTree, PROVIDED, type Tree } from "./index.ts";
import { packageAssets } from "./assets.ts";
import { Parsers } from "./parsers.ts";

export { PROVIDED };

/** The folder and the name of the package (not installed: a workspace package) that holds `file`.
 * A file in no package throws: a project uses only its own folder and packages. */
async function workspacePackage(tree: Tree, file: string, project: string): Promise<{ folder: string; name: string }> {
  for (let folder = parent(file); folder !== "."; folder = parent(folder)) {
    const text = await tree.read(`${folder}/package.json`);
    const name = text === null ? undefined : Parsers.PackageJson.parse(JSON.parse(text)).name;
    if (name !== undefined) return { folder, name };
  }
  throw new Error(
    `${project}/ imports ${file}, which is not in the project folder and not in a package: move the file into ${project}/, or import it from a package (a kit)`,
  );
}

/** The folder of a path, as `path.posix.dirname` gives it: `.` for a path with no folder. */
function parent(file: string): string {
  const at = file.lastIndexOf("/");
  return at < 0 ? "." : at === 0 ? "/" : file.slice(0, at);
}

/** The package folder in `node_modules` that holds `file`, or null. */
const installedPackage = (file: string): string | null =>
  /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1] ?? null;

/** The package files of the zip of the project in `folder` (a path from the root of `tree`): each
 * path in the zip, and the path in the tree that it is read from. The files of the project folder
 * itself are not in it. A Left has esbuild's messages (an error of the user's code). */
export async function packageFiles(
  bundler: Bundler,
  tree: Tree,
  folder: string,
): Promise<Either<Diagnostic[], Map<string, string>>> {
  const imports: ImportMap = Object.fromEntries(PROVIDED.map((name) => [name, name]));
  const bundled = await bundle(bundler, tree, `${folder}/index.ts`, imports);
  if (bundled._tag === "Left") return bundled;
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
  // The asset files of each package: a kit ships its pictures, clips and fonts (#922).
  for (const found of await packageAssets(tree, bundled.right.inputs, [folder])) {
    const at = found.folder.indexOf("node_modules/");
    const inZip = at >= 0 ? found.folder.slice(at) : `node_modules/${found.name}`;
    for (const file of found.files) files.set(`${inZip}/${file.slice(found.folder.length + 1)}`, file);
  }
  return { _tag: "Right", right: files };
}

/** The bytes of the zip of `entries` (path in the zip, bytes), in the order of the paths, with a
 * fixed time: the same files make the same zip. */
export function zipBytes(entries: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const sorted: Record<string, Uint8Array> = {};
  for (const [at, bytes] of [...entries].toSorted(([a], [b]) => a.localeCompare(b))) sorted[at] = bytes;
  return zipSync(sorted, { mtime: "2000-01-01T12:00:00Z" });
}

/** The files of the zip `bytes`, by paths from its root. A path that leaves the root throws. */
export function zipTree(bytes: Uint8Array): Tree & { bytes(path: string): Uint8Array | null } {
  const files = new Map<string, Uint8Array>();
  for (const [path, data] of Object.entries(unzipSync(bytes))) {
    if (path.endsWith("/")) continue;
    if (path.startsWith("/") || path.includes("\\") || path.split("/").includes("..")) {
      throw new Error(`the zip has the path ${path}, which is outside its root`);
    }
    files.set(path, data);
  }
  const text = new TextDecoder();
  const tree = pathsTree(files.keys(), (path) => {
    const data = files.get(path);
    return Promise.resolve(data === undefined ? null : text.decode(data));
  });
  return { ...tree, bytes: (path) => files.get(path) ?? null };
}
